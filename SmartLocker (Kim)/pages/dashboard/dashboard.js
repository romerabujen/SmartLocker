document.addEventListener('DOMContentLoaded', () => {
  const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  }[character]));

  const formatDate = (value) => {
    if (!value) return '—';
    const date = new Date(value.replace(' ', 'T'));
    return Number.isNaN(date.getTime())
      ? '—'
      : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  };

  const setText = (selector, value) => {
    const element = document.querySelector(selector);
    if (element) element.textContent = value;
  };
  let selectedLocker = null;
  let checkoutModal = null;
  let lockers = [];
  let reservations = [];
  let currentReservation = null;
  let selectedBuilding = 'all';
  let showAllLockers = false;

  const renderLockerCards = () => {
    const lockerOverview = document.querySelector('[data-locker-overview]');
    if (!lockerOverview) return;

    const filteredLockers = selectedBuilding === 'all'
      ? lockers
      : lockers.filter((locker) => locker.building === selectedBuilding);
    const visibleLockers = showAllLockers ? filteredLockers : filteredLockers.slice(0, 10);
    setText('[data-locker-count]', `${filteredLockers.filter((locker) => locker.current_status === 'available').length} available · ${filteredLockers.length} lockers`);

    lockerOverview.innerHTML = visibleLockers.length
      ? visibleLockers.map((locker) => {
        const status = ['available', 'reserved', 'pending', 'occupied', 'maintenance', 'offline']
          .includes(locker.current_status) ? locker.current_status : 'offline';
        const statusLabel = status === 'pending'
          ? 'Pending reservation'
          : status.charAt(0).toUpperCase() + status.slice(1);
        const label = [locker.building, locker.floor, locker.locker_number].filter(Boolean).join(' - ');
        const lockerReservation = reservations.find((reservation) =>
          String(reservation.locker_id) === String(locker.id)
          && ['pending', 'approved', 'active'].includes(reservation.status)
        );
        const canReserve = status === 'available' && !currentReservation;
        const canContinuePayment = lockerReservation?.status === 'pending'
          && lockerReservation.payment_status === 'pending';
        const action = canReserve
          ? `<button class="reserve-button" type="button" data-reserve-locker="${escapeHtml(locker.id)}" data-locker-name="${escapeHtml(label)}">Reserve &amp; Pay</button>`
          : canContinuePayment
            ? `<a class="reserve-button payment-button" href="../payment/payment.html?reservation_id=${encodeURIComponent(lockerReservation.id)}">Continue to payment</a>`
            : '';
        return `<div class="locker-card ${status}">
          <div class="locker-top">
            <span class="locker-name">${escapeHtml(label)}</span>
            <span class="locker-status-pill ${status === 'available' ? 'available-pill' : 'occupied-pill'}">${escapeHtml(statusLabel)}</span>
          </div>
          <p>${escapeHtml(locker.area || locker.size || 'Locker')}</p>
          ${action}
        </div>`;
      }).join('')
      : '<p class="locker-empty">No lockers found in this building.</p>';

    const seeMoreButton = document.querySelector('[data-see-more-lockers]');
    if (seeMoreButton) {
      seeMoreButton.hidden = filteredLockers.length <= 10;
      seeMoreButton.textContent = showAllLockers ? 'Show fewer lockers' : 'See more lockers';
      seeMoreButton.setAttribute('aria-expanded', showAllLockers ? 'true' : 'false');
    }

    document.querySelectorAll('[data-building-filter]').forEach((button) => {
      const active = button.dataset.buildingFilter === selectedBuilding;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };

  const loadDashboardData = async () => {
    const response = await fetch('../../php/student_data.php');
    const result = await response.json();
    if (!response.ok || result.success !== true) {
      throw new Error(result.message || 'Unable to load your locker information.');
    }
    window.smartLockerAssignment = result.assigned_locker || null;
    window.smartLockerAssignmentResolved = true;
    window.dispatchEvent(new CustomEvent('smartlocker:assignment-loaded', {
      detail: window.smartLockerAssignment
    }));

    reservations = result.reservations || [];
    currentReservation = reservations.find((reservation) =>
      ['pending', 'approved', 'active'].includes(reservation.status)
    );
    const currentLocker = currentReservation
      ? (result.lockers || []).find((locker) => String(locker.id) === String(currentReservation.locker_id))
      : null;

    const reservationLabel = currentReservation?.status === 'pending'
      ? (currentReservation.payment_status === 'paid'
        ? 'Payment submitted'
        : currentReservation.payment_status === 'pending' ? 'Payment pending' : 'Reservation pending')
      : currentReservation ? 'Locker reserved' : 'Account ready';
    setText('[data-account-status]', reservationLabel);
    setText('[data-current-status-tag]', currentReservation
      ? currentReservation.status.charAt(0).toUpperCase() + currentReservation.status.slice(1)
      : 'No active locker');
    setText('[data-current-building]', currentLocker?.building || '—');
    setText('[data-current-floor]', currentLocker?.floor || '—');
    setText('[data-current-locker]', currentReservation?.locker_number || '—');
    setText('[data-current-status-text]', currentReservation?.status?.toUpperCase() || '—');
    setText('[data-current-reservation]', currentReservation ? 'Active' : '—');
    setText('[data-current-expiration]', formatDate(currentReservation?.ends_at));

    const statusTag = document.querySelector('[data-current-status-tag]');
    statusTag?.classList.toggle('status-occupied', Boolean(currentReservation));
    statusTag?.classList.toggle('status-none', !currentReservation);

    lockers = result.lockers || [];
    renderLockerCards();

    const accessHistory = document.querySelector('[data-access-history]');
    const accessLogs = result.access_logs || [];
    if (accessHistory) accessHistory.innerHTML = accessLogs.length
      ? accessLogs.map((entry) => {
        const date = entry.occurred_at ? new Date(entry.occurred_at.replace(' ', 'T')) : null;
        const validDate = date && !Number.isNaN(date.getTime());
        const successful = Number(entry.was_successful) === 1;
        return `<tr>
          <td>${validDate ? escapeHtml(date.toLocaleDateString()) : '—'}</td>
          <td>${validDate ? escapeHtml(date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })) : '—'}</td>
          <td>${escapeHtml(entry.locker_number)}</td>
          <td>—</td>
          <td>${escapeHtml(String(entry.event_type || '').replaceAll('_', ' '))}</td>
          <td><span class="status-badge ${successful ? 'success' : 'failed'}">${successful ? 'Successful' : 'Denied'}</span></td>
        </tr>`;
      }).join('')
      : '<tr><td colspan="6">No access history yet.</td></tr>';

    const notifications = document.querySelector('[data-dashboard-notifications]');
    const reservationNotice = currentReservation
      ? currentReservation.status === 'pending' && currentReservation.payment_status === 'pending'
        ? `Payment for locker ${escapeHtml(currentReservation.locker_number)} is pending.`
        : currentReservation.status === 'pending' && currentReservation.payment_status === 'paid'
          ? `Payment for locker ${escapeHtml(currentReservation.locker_number)} is awaiting administrator approval.`
          : currentReservation.status === 'pending'
            ? `Reservation for locker ${escapeHtml(currentReservation.locker_number)} is awaiting administrator approval.`
          : `Your reservation for locker ${escapeHtml(currentReservation.locker_number)} is active.`
      : 'You do not have a locker reservation yet.';
    if (notifications) notifications.innerHTML = `<li>${reservationNotice}</li>`;
  };

  document.addEventListener('click', async (event) => {
    const buildingFilter = event.target.closest('[data-building-filter]');
    if (buildingFilter) {
      selectedBuilding = buildingFilter.dataset.buildingFilter;
      showAllLockers = false;
      renderLockerCards();
      return;
    }

    if (event.target.closest('[data-see-more-lockers]')) {
      showAllLockers = !showAllLockers;
      renderLockerCards();
      return;
    }

    const reserveButton = event.target.closest('[data-reserve-locker]');
    if (reserveButton) {
      selectedLocker = { id: reserveButton.dataset.reserveLocker, name: reserveButton.dataset.lockerName };
      setText('[data-checkout-locker]', selectedLocker.name);
      const errorElement = document.querySelector('[data-checkout-error]');
      if (errorElement) errorElement.hidden = true;
      checkoutModal?.show();
      return;
    }

    const checkoutButton = event.target.closest('[data-start-checkout]');
    if (!checkoutButton || !selectedLocker) return;

    checkoutButton.disabled = true;
    const errorElement = document.querySelector('[data-checkout-error]');
    if (errorElement) errorElement.hidden = true;
    const formData = new FormData();
    formData.append('locker_id', selectedLocker.id);
    formData.append('duration', document.querySelector('[data-rental-term]').value);

    try {
      const response = await fetch('../../php/create_checkout.php', { method: 'POST', body: formData });
      const result = await response.json();
      if (!response.ok || result.success !== true) {
        throw new Error(result.message || 'Unable to reserve this locker.');
      }
      window.location.href = result.payment_url;
    } catch (error) {
      if (errorElement) {
        errorElement.textContent = error.message;
        errorElement.hidden = false;
      }
      checkoutButton.disabled = false;
    }
  });

  const checkoutModalElement = document.getElementById('lockerCheckoutModal');
  if (checkoutModalElement && window.bootstrap?.Modal) {
    checkoutModal = new bootstrap.Modal(checkoutModalElement);
  }

  loadDashboardData().catch((error) => {
    window.smartLockerAssignmentResolved = true;
    window.dispatchEvent(new CustomEvent('smartlocker:assignment-error'));
    setText('[data-current-status-tag]', 'Unavailable');
    const lockerOverview = document.querySelector('[data-locker-overview]');
    if (lockerOverview) {
      lockerOverview.innerHTML = `<p class="locker-empty">${escapeHtml(error.message)}</p>`;
    }
    const accessHistory = document.querySelector('[data-access-history]');
    if (accessHistory) {
      accessHistory.innerHTML = '<tr><td colspan="6">Unable to load access history.</td></tr>';
    }
    setText('[data-locker-count]', 'Unavailable');
  });
});
