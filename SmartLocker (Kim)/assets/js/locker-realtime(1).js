
import {
  auth,
  database,
  getIdTokenResult,
  onValue,
  off,
  ref,
  runTransaction,
  signInWithCustomToken,
  signOut
} from './firebase.js';

const lockerDefinition = {
  lockerId: 'HPSB-F01-L01',
  building: 'HPSB',
  floor: 'Floor 1',
  area: 'Main Locker Area',
  lockerNumber: 'Locker 01',
  deviceId: 'ESP32-LOCKER-01'
};

// These must match the RFID UIDs registered in the ESP32 firmware.
const verifiedCardKeys = ['832E5C4D', '91C9B366'];

let adminEvents = [];
let activeStudentStatusRef = null;
let activeStudentLogsRef = null;
let activeAdminLockerRef = null;
let activeAdminLogsRef = null;
let statusInterval = null;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#039;'
}[character]));

const formatTimestamp = (value, options = {}) => {
  const timestamp = Number(value);
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '—';
  return new Date(timestamp).toLocaleString([], options);
};

const setFirebaseMessage = (message) => {
  document.querySelectorAll('[data-firebase-status]').forEach((element) => {
    element.textContent = message;
  });
};

const setText = (selector, value, fallback = '—') => {
  const element = document.querySelector(selector);
  if (element) element.textContent = value == null || value === '' ? fallback : String(value);
};

const stopStudentListeners = () => {
  if (activeStudentStatusRef) off(activeStudentStatusRef);
  if (activeStudentLogsRef) off(activeStudentLogsRef);
  activeStudentStatusRef = null;
  activeStudentLogsRef = null;
};

const stopAdminListeners = () => {
  if (activeAdminLockerRef) off(activeAdminLockerRef);
  if (activeAdminLogsRef) off(activeAdminLogsRef);
  activeAdminLockerRef = null;
  activeAdminLogsRef = null;

  if (statusInterval !== null) {
    window.clearInterval(statusInterval);
    statusInterval = null;
  }
};

// ============================================================
// FIREBASE SESSION
// ============================================================

const establishFirebaseSession = async (expectedRole) => {
  const response = await fetch('../../php/firebase_custom_token.php', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok || result.success !== true || !result.token || !result.uid) {
    throw new Error(result.message || 'Unable to connect your account to Firebase.');
  }

  const credential = await signInWithCustomToken(auth, result.token);

  if (credential.user.uid !== result.uid) {
    await signOut(auth);
    throw new Error('Firebase returned an unexpected account identity.');
  }

  const tokenResult = await getIdTokenResult(credential.user, true);

  if (tokenResult.claims.role !== expectedRole) {
    await signOut(auth);
    throw new Error(`Firebase account is missing the expected ${expectedRole} role.`);
  }

  return credential.user;
};

const isAdmin = async (user) => {
  if (!user) return false;

  const tokenResult = await getIdTokenResult(user, true);
  return tokenResult.claims.role === 'admin';
};

// ============================================================
// LOCKER METADATA
// ============================================================

const seedLockerMetadata = async (assignment) => {
  const lockerReference = ref(database, `lockers/${lockerDefinition.lockerId}`);

  const seed = {
    ...lockerDefinition,
    assignedStudentUid: assignment.firebase_uid,
    assignedStudentName: String(assignment.student_name || '').trim()
  };

  for (const [key, value] of Object.entries(seed)) {
    await runTransaction(
      ref(database, `lockers/${lockerDefinition.lockerId}/${key}`),
      (currentValue) => currentValue === null ? value : undefined,
      { applyLocally: false }
    );
  }

  const snapshot = await new Promise((resolve, reject) => {
    onValue(lockerReference, resolve, reject, { onlyOnce: true });
  });

  const locker = snapshot.val() || {};

  const matches = Object.entries(seed).every(([key, expected]) => {
    const actual = locker[key];

    if (key === 'area') {
      return String(actual || '').trim().toLowerCase() === expected.toLowerCase();
    }

    return actual === expected;
  });

  if (!matches) {
    throw new Error('Firebase contains conflicting locker metadata. Existing values were not overwritten.');
  }

  return locker;
};

// ============================================================
// RFID CARD MAPPINGS
// ============================================================

const seedVerifiedCardMappings = async (assignment) => {
  const studentUid = assignment.firebase_uid;
  const studentName = String(assignment.student_name || '').trim();

  for (const cardKey of verifiedCardKeys) {
    const cardReference = ref(database, `rfidCards/${cardKey}`);

    const transaction = await runTransaction(
      cardReference,
      (currentValue) => {
        if (currentValue === null) {
          return studentName ? { studentUid, studentName } : { studentUid };
        }

        if (typeof currentValue !== 'object' || Array.isArray(currentValue)) return;
        if (currentValue.studentUid && currentValue.studentUid !== studentUid) return;
        if (studentName && currentValue.studentName && currentValue.studentName !== studentName) return;

        const extraFields = Object.keys(currentValue)
          .some((key) => !['studentUid', 'studentName'].includes(key));

        if (extraFields) return;

        return {
          studentUid,
          ...(studentName ? { studentName } : {}),
          ...(!studentName && currentValue.studentName
            ? { studentName: currentValue.studentName }
            : {})
        };
      },
      { applyLocally: false }
    );

    const mapping = transaction.snapshot.val();

    if (
      !mapping ||
      mapping.studentUid !== studentUid ||
      (studentName && mapping.studentName !== studentName)
    ) {
      throw new Error(`RFID mapping conflict for card ${cardKey}; existing data was not overwritten.`);
    }
  }
};

// ============================================================
// ADMIN ACCESS LOG RENDERING
// ============================================================

const renderAdminEvents = (events) => {
  const lockerFilter = document.querySelector('[data-log-filter-locker]')?.value || '';
  const studentFilter = document.querySelector('[data-log-filter-student]')?.value.trim().toLowerCase() || '';
  const dateFilter = document.querySelector('[data-log-filter-date]')?.value || '';
  const cardFilter = document.querySelector('[data-log-filter-card]')?.value.trim().toLowerCase() || '';

  const filteredEvents = events.filter((event) => {
    const timestamp = Number(event.timestamp);

    const localDate = Number.isFinite(timestamp) && timestamp > 0
      ? new Date(timestamp).toLocaleDateString('en-CA')
      : '';

    const student = `${event.studentUid || ''} ${event.studentName || ''}`.toLowerCase();

    return (!lockerFilter || event.lockerId === lockerFilter)
      && (!studentFilter || student.includes(studentFilter))
      && (!dateFilter || localDate === dateFilter)
      && (!cardFilter || String(event.cardUID || '').toLowerCase().includes(cardFilter));
  });

  const tableBody = document.querySelector('[data-firebase-access-logs]');
  if (!tableBody) return;

  tableBody.innerHTML = filteredEvents.length
    ? filteredEvents.map((event) => {
        const granted = event.status === 'GRANTED';
        const student = event.studentName || event.studentUid || 'Unknown / unregistered';

        return `<tr>
          <td>${escapeHtml(formatTimestamp(event.timestamp))}</td>
          <td>${escapeHtml(event.lockerId || '—')}</td>
          <td>${escapeHtml(student)}</td>
          <td>${escapeHtml(event.cardUID || '—')}</td>
          <td>${escapeHtml(event.action || 'NO_ACTION')}</td>
          <td><span class="result ${granted ? 'success' : 'failed'}">${granted ? 'Granted' : 'Denied'}</span></td>
          <td>${escapeHtml(event.deviceId || '—')}</td>
        </tr>`;
      }).join('')
    : '<tr><td colspan="7" class="empty">No RFID access attempts match these filters.</td></tr>';

  const resultCount = document.querySelector('[data-firebase-log-count]');

  if (resultCount) {
    resultCount.textContent = `${filteredEvents.length} matching attempt${filteredEvents.length === 1 ? '' : 's'}`;
  }
};

// ============================================================
// ADMIN LIVE MONITOR
// ============================================================

const startAdminMonitor = async () => {
  if (!await isAdmin(auth.currentUser)) {
    throw new Error('This Firebase account is not authorized for administrator monitoring.');
  }

  const configResponse = await fetch('../../php/firebase_locker_config.php', {
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { Accept: 'application/json' }
  });

  const config = await configResponse.json().catch(() => ({}));

  if (!configResponse.ok || config.success !== true || !config.locker) {
    throw new Error(config.message || 'Unable to verify the existing locker assignment.');
  }

  const assignment = config.locker;

  if (
    assignment.locker_id !== lockerDefinition.lockerId ||
    assignment.student_id !== 'K12150070' ||
    !assignment.firebase_uid
  ) {
    throw new Error('The active MySQL assignment or Firebase identity does not match the confirmed mapping.');
  }

  setText('[data-monitor-student-name]', assignment.student_name);
  setText('[data-monitor-student-id]', `Student ID: ${assignment.student_id}`);
  setText('[data-monitor-student-uid]', `Firebase UID: ${assignment.firebase_uid}`);

  await seedLockerMetadata(assignment);
  await seedVerifiedCardMappings(assignment);

  stopAdminListeners();

  const lockerStatus = document.querySelector('[data-monitor-lock-status]');
  const deviceStatus = document.querySelector('[data-monitor-device-status]');
  const lastSeen = document.querySelector('[data-monitor-last-seen]');

  activeAdminLockerRef = ref(database, `lockers/${lockerDefinition.lockerId}`);

  let latestLockerSnapshot = {};

  const renderLockerStatus = () => {
    if (lockerStatus) {
      lockerStatus.textContent = latestLockerSnapshot.status || 'Unknown';
    }

    const lastSeenAt = Number(latestLockerSnapshot.lastSeenAt);

    const online = Number.isFinite(lastSeenAt) &&
      lastSeenAt > 0 &&
      Date.now() - lastSeenAt < 90000;

    if (deviceStatus) {
      deviceStatus.textContent = online ? 'Online' : 'Offline';
      deviceStatus.classList.toggle('device-online', online);
    }

    if (lastSeen) {
      lastSeen.textContent = lastSeenAt > 0
        ? formatTimestamp(lastSeenAt)
        : 'No heartbeat received';
    }
  };

  onValue(activeAdminLockerRef, (snapshot) => {
    latestLockerSnapshot = snapshot.val() || {};
    renderLockerStatus();
  }, (error) => {
    if (deviceStatus) deviceStatus.textContent = 'Unavailable';
    if (lockerStatus) lockerStatus.textContent = 'Unavailable';

    setFirebaseMessage(`Locker status unavailable: ${error.message}`);
  });

  statusInterval = window.setInterval(renderLockerStatus, 15000);

  const filters = document.querySelector('[data-firebase-log-filters]');

  filters?.querySelectorAll('input, select').forEach((filter) => {
    filter.addEventListener('input', () => renderAdminEvents(adminEvents));
    filter.addEventListener('change', () => renderAdminEvents(adminEvents));
  });

  activeAdminLogsRef = ref(database, 'accessLogs');

  onValue(activeAdminLogsRef, (snapshot) => {
    const values = snapshot.val() || {};

    adminEvents = Object.values(values)
      .filter((entry) => entry && typeof entry === 'object')
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));

    renderAdminEvents(adminEvents);
    setFirebaseMessage('Live Firebase monitoring connected.');
  }, (error) => {
    setFirebaseMessage(`Access logs unavailable: ${error.message}`);
  });
};

// ============================================================
// STUDENT LOCKER DASHBOARD
// ============================================================

const showStudentLocker = (assignment) => {
  stopStudentListeners();

  const emptyMessage = document.querySelector('[data-assigned-locker-empty]');
  const details = document.querySelector('[data-assigned-locker-details]');
  const statusText = document.querySelector('[data-student-lock-status]');
  const historyBody = document.querySelector('[data-access-history]');

  if (!assignment) {
    if (emptyMessage) {
      emptyMessage.hidden = false;
      emptyMessage.textContent = 'You do not currently have an assigned locker. Please contact the administrator.';
    }

    if (details) details.hidden = true;
    if (statusText) statusText.textContent = 'No assigned locker';

    if (historyBody) {
      historyBody.innerHTML = '<tr><td colspan="6">No assigned locker access history.</td></tr>';
    }

    return;
  }

  if (emptyMessage) emptyMessage.hidden = true;
  if (details) details.hidden = false;

  const lockerId = String(assignment.locker_id || '');

  const fields = {
    '[data-student-locker-id]': assignment.locker_id,
    '[data-student-locker-building]': assignment.building,
    '[data-student-locker-floor]': assignment.floor,
    '[data-student-locker-area]': lockerId === lockerDefinition.lockerId
      ? lockerDefinition.area
      : assignment.area,
    '[data-student-locker-number]': lockerId === lockerDefinition.lockerId
      ? lockerDefinition.lockerNumber
      : assignment.locker_number
  };

  Object.entries(fields).forEach(([selector, value]) => setText(selector, value));

  if (!/^[A-Za-z0-9_-]+$/.test(lockerId)) {
    if (statusText) statusText.textContent = 'Invalid locker assignment';

    setFirebaseMessage('Locker assignment contains an invalid locker identifier.');
    return;
  }

  if (!auth.currentUser) {
    if (statusText) statusText.textContent = 'Waiting for Firebase authentication';

    if (historyBody) {
      historyBody.innerHTML = '<tr><td colspan="6">Waiting for secure connection...</td></tr>';
    }

    return;
  }

  const studentUid = auth.currentUser.uid;

  // Exact path written by the ESP32:
  // studentAccessLogs/{studentUid}/{lockerId}/{logId}
  activeStudentStatusRef = ref(database, `lockers/${lockerId}`);
  activeStudentLogsRef = ref(database, `studentAccessLogs/${studentUid}/${lockerId}`);

  if (historyBody) {
    historyBody.innerHTML = '<tr><td colspan="6">Loading access history...</td></tr>';
  }

  onValue(activeStudentStatusRef, (snapshot) => {
    const locker = snapshot.val();

    if (!locker) {
      if (statusText) statusText.textContent = 'Not initialized';

      setFirebaseMessage('Locker status is not initialized in Firebase. Ask an administrator to check the ESP32 heartbeat.');
      return;
    }

    if (statusText) statusText.textContent = locker.status || 'Unknown';
  }, (error) => {
    if (statusText) statusText.textContent = 'Unavailable';

    setFirebaseMessage(`Assigned locker status unavailable: ${error.message}`);
  });

  onValue(activeStudentLogsRef, (snapshot) => {
    const values = snapshot.val() || {};

    const events = Object.values(values)
      .filter((entry) => entry && typeof entry === 'object')
      .sort((a, b) => Number(b.timestamp || 0) - Number(a.timestamp || 0));

    if (!historyBody) return;

    historyBody.innerHTML = events.length
      ? events.map((event) => {
          const granted = event.status === 'GRANTED';
          const timestamp = Number(event.timestamp);

          const date = Number.isFinite(timestamp) && timestamp > 0
            ? new Date(timestamp)
            : null;

          return `<tr>
            <td>${escapeHtml(date ? date.toLocaleDateString() : '—')}</td>
            <td>${escapeHtml(date ? date.toLocaleTimeString([], {
              hour: 'numeric',
              minute: '2-digit'
            }) : '—')}</td>
            <td>${escapeHtml(event.lockerId || lockerId)}</td>
            <td>${escapeHtml(event.cardUID || '—')}</td>
            <td>${escapeHtml(event.action || 'NO_ACTION')}</td>
            <td><span class="status-badge ${granted ? 'success' : 'failed'}">${granted ? 'Granted' : 'Denied'}</span></td>
          </tr>`;
        }).join('')
      : '<tr><td colspan="6">No RFID access history yet. A record will appear after the ESP32 successfully uploads a student access event.</td></tr>';

    setFirebaseMessage('Live student access history connected.');
  }, (error) => {
    console.error('Student access history error:', error);

    if (historyBody) {
      historyBody.innerHTML = '<tr><td colspan="6">Unable to load real-time access history.</td></tr>';
    }

    setFirebaseMessage(`Student access history unavailable: ${error.message}`);
  });
};

// ============================================================
// STUDENT ASSIGNMENT EVENTS
// ============================================================

const assignmentElement = document.querySelector('[data-student-assigned-locker]');

let currentAssignment = window.smartLockerAssignment || null;
let studentAssignmentResolved = window.smartLockerAssignmentResolved === true;

window.addEventListener('smartlocker:assignment-loaded', (event) => {
  currentAssignment = event.detail || null;
  studentAssignmentResolved = true;

  if (auth.currentUser) {
    showStudentLocker(currentAssignment);
  }
});

window.addEventListener('smartlocker:assignment-error', () => {
  studentAssignmentResolved = true;

  const emptyMessage = document.querySelector('[data-assigned-locker-empty]');

  if (emptyMessage) {
    emptyMessage.hidden = false;
    emptyMessage.textContent = 'Unable to verify your locker assignment. Please try again or contact the administrator.';
  }
});

// ============================================================
// LOGOUT
// ============================================================

document.addEventListener('click', async (event) => {
  const logoutButton = event.target.closest('[data-action="logout"]');

  if (!logoutButton) return;

  event.preventDefault();
  event.stopImmediatePropagation();

  stopStudentListeners();
  stopAdminListeners();

  try {
    await signOut(auth);
  } catch (error) {
    setFirebaseMessage(`Firebase sign-out failed: ${error.message}`);
  }

  try {
    const response = await fetch('../../php/logout.php', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store'
    });

    if (!response.ok) {
      throw new Error('The PHP session could not be closed cleanly.');
    }
  } catch (error) {
    console.error('PHP logout error:', error);
  } finally {
    window.location.href = '../login/login.html';
  }
}, true);

// ============================================================
// INITIALIZE REAL-TIME FEATURES
// ============================================================

const adminElement = document.querySelector('[data-firebase-admin-monitor]');

if (assignmentElement || adminElement) {
  const expectedRole = adminElement ? 'admin' : 'student';

  establishFirebaseSession(expectedRole)
    .then(async () => {
      if (adminElement) {
        await startAdminMonitor();
        return;
      }

      if (assignmentElement && studentAssignmentResolved) {
        showStudentLocker(currentAssignment);
      } else if (assignmentElement) {
        setFirebaseMessage('Firebase connected. Waiting for your locker assignment...');
      }
    })
    .catch((error) => {
      console.error('Firebase initialization error:', error);

      setFirebaseMessage(`Realtime Firebase features unavailable: ${error.message}`);

      if (assignmentElement) {
        const statusText = document.querySelector('[data-student-lock-status]');

        if (statusText) {
          statusText.textContent = 'Unavailable';
        }

        const historyBody = document.querySelector('[data-access-history]');

        if (historyBody) {
          historyBody.innerHTML = '<tr><td colspan="6">Firebase connection unavailable. Please reload or contact the administrator.</td></tr>';
        }
      }
    });
}

// Clean up Firebase listeners when navigating away from this page.
window.addEventListener('pagehide', () => {
  stopStudentListeners();
  stopAdminListeners();
});
