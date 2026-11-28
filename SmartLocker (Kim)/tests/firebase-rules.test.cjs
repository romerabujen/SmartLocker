const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const {
  after,
  before,
  beforeEach,
  test
} = require('node:test');
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds
} = require('@firebase/rules-unit-testing');
const {
  get,
  ref,
  set,
  query,
  orderByChild,
  equalTo
} = require('firebase/database');

const PROJECT_ID = 'demo-smartlocker';
const ADMIN_UID = 'E8isWk3WidP6IBMHykedehK6tJg2';
const STUDENT_UID = 'XcdtGZqcBpMRdY3MNJdLNr4kPCv1';
const OTHER_STUDENT_UID = 'other-student-uid';
const DEVICE_UID = 'mr7avGBijCUD3dQDn84XDKGWxGF3';
const LOCKER_ID = 'HPSB-F01-L01';
const DEVICE_ID = 'ESP32-LOCKER-01';
const TEST_STUDENT_NAME = 'Emulator Fixture Student';

let testEnv;

const fixture = {
  lockers: {
    [LOCKER_ID]: {
      lockerId: LOCKER_ID,
      building: 'HPSB',
      floor: 'Floor 1',
      area: 'Main Locker Area',
      lockerNumber: 'Locker 01',
      deviceId: DEVICE_ID,
      assignedStudentUid: STUDENT_UID,
      assignedStudentName: TEST_STUDENT_NAME,
      status: 'LOCKED',
      lastSeenAt: 1790000000000
    },
    'HPSB-F01-L02': {
      lockerId: 'HPSB-F01-L02',
      assignedStudentUid: OTHER_STUDENT_UID,
      status: 'LOCKED'
    }
  },
  accessLogs: {
    'existing-admin-log': {
      lockerId: LOCKER_ID,
      building: 'HPSB',
      floor: 'Floor 1',
      area: 'Main Locker Area',
      lockerNumber: 'Locker 01',
      deviceId: DEVICE_ID,
      cardUID: '83 2E 5C 4D',
      cardKey: '832E5C4D',
      status: 'GRANTED',
      action: 'UNLOCK',
      timestamp: 1790000000000,
      studentUid: STUDENT_UID,
      studentName: TEST_STUDENT_NAME
    },
    'other-student-log': {
      lockerId: LOCKER_ID,
      building: 'HPSB',
      floor: 'Floor 1',
      area: 'Main Locker Area',
      lockerNumber: 'Locker 01',
      deviceId: DEVICE_ID,
      cardUID: 'AA BB CC DD',
      cardKey: 'AABBCCDD',
      status: 'GRANTED',
      action: 'UNLOCK',
      timestamp: 1790000000000,
      studentUid: OTHER_STUDENT_UID,
      studentName: 'Other Emulator Student'
    }
  },
  studentAccessLogs: {
    [STUDENT_UID]: {
      [LOCKER_ID]: {
        'existing-student-log': {
          lockerId: LOCKER_ID,
          building: 'HPSB',
          floor: 'Floor 1',
          area: 'Main Locker Area',
          lockerNumber: 'Locker 01',
          deviceId: DEVICE_ID,
          cardUID: '83 2E 5C 4D',
          cardKey: '832E5C4D',
          status: 'GRANTED',
          action: 'UNLOCK',
          timestamp: 1790000000000
        }
      }
    }
  }
};

const mappedCard = () => ({
  studentUid: STUDENT_UID,
  studentName: TEST_STUDENT_NAME
});

const seedMappedCard = async (cardKey) => {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await set(
      ref(context.database(), `rfidCards/${cardKey}`),
      mappedCard()
    );
  });
};

const accessEvent = ({
  cardUID = '83 2E 5C 4D',
  cardKey = '832E5C4D',
  status = 'GRANTED',
  action = 'UNLOCK',
  registered = true
} = {}) => ({
  lockerId: LOCKER_ID,
  building: 'HPSB',
  floor: 'Floor 1',
  area: 'Main Locker Area',
  lockerNumber: 'Locker 01',
  deviceId: DEVICE_ID,
  cardUID,
  cardKey,
  status,
  action,
  timestamp: Date.now() - 1000,
  ...(registered
    ? { studentUid: STUDENT_UID, studentName: TEST_STUDENT_NAME }
    : { studentName: 'Unknown' })
});

const studentEvent = (event) => {
  const { studentUid, studentName, ...copy } = event;
  return copy;
};

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: {
      host: '127.0.0.1',
      port: 9000,
      rules: fs.readFileSync(
        path.resolve(__dirname, '..', 'database', 'firebase.rules.json'),
        'utf8'
      )
    }
  });
});

beforeEach(async () => {
  await testEnv.clearDatabase();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await set(ref(context.database(), '/'), fixture);
  });
});

after(async () => {
  await testEnv?.cleanup();
});

test('admin can read locker metadata and all access logs', async () => {
  const db = testEnv.authenticatedContext(ADMIN_UID, { role: 'admin' }).database();

  await assertSucceeds(get(ref(db, `lockers/${LOCKER_ID}`)));
  await assertSucceeds(get(ref(db, 'accessLogs')));
});

test('assigned student can read their locker and own student logs only', async () => {
  const db = testEnv.authenticatedContext(STUDENT_UID, { role: 'student' }).database();

  await assertSucceeds(get(ref(db, `lockers/${LOCKER_ID}`)));
  await assertSucceeds(
    get(ref(db, `studentAccessLogs/${STUDENT_UID}/${LOCKER_ID}`))
  );
  const filteredLogs = await assertSucceeds(
    get(query(
      ref(db, 'accessLogs'),
      orderByChild('studentUid'),
      equalTo(STUDENT_UID)
    ))
  );
  assert.deepEqual(Object.keys(filteredLogs.val()), ['existing-admin-log']);
  await assertFails(get(ref(db, 'lockers/HPSB-F01-L02')));
  await assertFails(get(ref(db, 'accessLogs')));
  await assertFails(get(ref(db, 'accessLogs/existing-admin-log')));
});

test('another student cannot read the assigned locker or its student logs', async () => {
  const db = testEnv
    .authenticatedContext(OTHER_STUDENT_UID, { role: 'student' })
    .database();

  await assertFails(get(ref(db, `lockers/${LOCKER_ID}`)));
  await assertFails(
    get(ref(db, `studentAccessLogs/${STUDENT_UID}/${LOCKER_ID}`))
  );
  await assertFails(
    get(query(
      ref(db, 'accessLogs'),
      orderByChild('studentUid'),
      equalTo(OTHER_STUDENT_UID)
    ))
  );
});

test('ESP32 can update status and heartbeat but not locker metadata', async () => {
  const db = testEnv.authenticatedContext(DEVICE_UID).database();

  await assertSucceeds(set(ref(db, `lockers/${LOCKER_ID}/status`), 'UNLOCKED'));
  await assertSucceeds(
    set(ref(db, `lockers/${LOCKER_ID}/lastSeenAt`), Date.now() - 1000)
  );
  await assertFails(
    set(ref(db, `lockers/${LOCKER_ID}/building`), 'Unauthorized Building')
  );
  await assertFails(
    set(ref(db, `lockers/${LOCKER_ID}/deviceId`), 'UNAUTHORIZED-DEVICE')
  );
});

test('ESP32 can create a valid admin log but cannot overwrite it', async () => {
  await seedMappedCard('832E5C4D');
  const db = testEnv.authenticatedContext(DEVICE_UID).database();
  const logRef = ref(db, 'accessLogs/new-esp32-log');
  const event = accessEvent();

  await assertSucceeds(set(logRef, event));
  await assertFails(set(logRef, { ...event, action: 'LOCK' }));
});

test('ESP32 can create a student log for a mapped card and GRANTED event', async () => {
  await seedMappedCard('832E5C4D');
  const db = testEnv.authenticatedContext(DEVICE_UID).database();
  const event = accessEvent();

  await assertSucceeds(
    set(
      ref(
        db,
        `studentAccessLogs/${STUDENT_UID}/${LOCKER_ID}/granted-test-log`
      ),
      studentEvent(event)
    )
  );
});

test('ESP32 cannot create student logs for DENIED or unmapped card events', async () => {
  await seedMappedCard('832E5C4D');
  const db = testEnv.authenticatedContext(DEVICE_UID).database();
  const deniedEvent = accessEvent({
    status: 'DENIED',
    action: 'NO_ACTION'
  });
  const unmappedEvent = accessEvent({
    cardUID: 'DE AD BE EF',
    cardKey: 'DEADBEEF',
    registered: false
  });

  await assertFails(
    set(
      ref(
        db,
        `studentAccessLogs/${STUDENT_UID}/${LOCKER_ID}/denied-test-log`
      ),
      studentEvent(deniedEvent)
    )
  );
  await assertFails(
    set(
      ref(
        db,
        `studentAccessLogs/${STUDENT_UID}/${LOCKER_ID}/unmapped-test-log`
      ),
      studentEvent(unmappedEvent)
    )
  );
});

test('admin can seed only the two permitted RFID card keys', async () => {
  const db = testEnv.authenticatedContext(ADMIN_UID, { role: 'admin' }).database();

  await assertSucceeds(
    set(ref(db, 'rfidCards/832E5C4D'), mappedCard())
  );
  await assertSucceeds(
    set(ref(db, 'rfidCards/91C9B366'), mappedCard())
  );
  await assertFails(
    set(ref(db, 'rfidCards/DEADBEEF'), mappedCard())
  );
});

test('unauthenticated user cannot read or write protected data', async () => {
  const db = testEnv.unauthenticatedContext().database();

  await assertFails(get(ref(db, `lockers/${LOCKER_ID}`)));
  await assertFails(get(ref(db, 'accessLogs')));
  await assertFails(
    set(ref(db, `lockers/${LOCKER_ID}/status`), 'UNLOCKED')
  );
  await assertFails(
    set(ref(db, 'accessLogs/unauthenticated-log'), accessEvent())
  );
});

test('admin cannot change the assigned student UID or device-managed fields', async () => {
  const db = testEnv.authenticatedContext(ADMIN_UID, { role: 'admin' }).database();

  await assertFails(
    set(
      ref(db, `lockers/${LOCKER_ID}/assignedStudentUid`),
      OTHER_STUDENT_UID
    )
  );
  await assertFails(
    set(ref(db, `lockers/${LOCKER_ID}/status`), 'UNLOCKED')
  );
  await assertFails(
    set(ref(db, `lockers/${LOCKER_ID}/lastSeenAt`), Date.now() - 1000)
  );
});
