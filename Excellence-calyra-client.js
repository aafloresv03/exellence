'use strict';
const CALYRA_API = 'https://calyra-app.es/api/index.php/v1/booking/';
// Set to the public slug selected for Excellence in Calyra before deployment.
const CALYRA_BUSINESS = 'excellence-hair-artist';
const get = id => document.getElementById(id);
let session;
try { session = JSON.parse(sessionStorage.getItem('excellence-session') || 'null'); } catch { session = null; }
function storeSession(value) {
  session = value;
  if (value) sessionStorage.setItem('excellence-session', JSON.stringify(value));
  else sessionStorage.removeItem('excellence-session');
}
async function api(action, data, retry = true) {
  const response = await fetch(CALYRA_API + CALYRA_BUSINESS + '/' + action, {
    method: data === undefined ? 'GET' : 'POST',
    headers: {
      ...(data === undefined ? {} : {'Content-Type': 'application/json'}),
      ...(session?.idToken ? {Authorization: 'Bearer ' + session.idToken} : {}),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => ({}));
  if (response.status === 401 && retry && session?.refreshToken && !['login','register','refresh','password'].includes(action)) {
    try {
      const renewed = await api('refresh', {refreshToken: session.refreshToken}, false);
      storeSession({...session, ...renewed});
    } catch (error) {
      storeSession(null);
      throw error;
    }
    return api(action, data, false);
  }
  if (!response.ok) throw Error(result.error?.message || 'No se pudo conectar con Calyra. Inténtalo de nuevo.');
  return result;
}
const money = cents => new Intl.NumberFormat('es-ES', {style:'currency', currency:'EUR'}).format(cents / 100);
const dateLabel = value => new Intl.DateTimeFormat('es-ES', {dateStyle:'long', timeStyle:'short', timeZone:'Europe/Madrid'}).format(new Date(value));
function stripeCheckoutUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'checkout.stripe.com') throw Error('No se pudo abrir el pago seguro.');
  return parsed.href;
}
function openStripeCheckout(url) { location.assign(stripeCheckoutUrl(url)); }

if (get('login')) initLogin();
if (get('profile')) initProfile().catch(error => {
  get('profile').hidden = false;
  get('profile-status').textContent = error.message;
});

function initLogin() {
  const login = get('login');
  const register = get('register');
  const toggle = enabled => {
    login.hidden = enabled;
    register.hidden = !enabled;
    get('register-prompt').hidden = enabled;
    document.querySelector('h1').textContent = enabled ? 'Crea tu cuenta' : 'Qué bien verte.';
    (enabled ? register.elements.fullName : login.elements.identifier).focus();
  };
  get('show-register').onclick = () => toggle(true);
  get('show-login').onclick = () => toggle(false);
  for (const [form, action, status] of [[login, 'login', get('login-status')], [register, 'register', get('register-status')]]) {
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const button = form.querySelector('button[type=submit]');
      const fields = form.elements;
      if (action === 'register' && fields.password.value !== fields.confirmation.value) {
        status.textContent = 'Las contraseñas tienen que coincidir.';
        return;
      }
      button.disabled = true;
      status.textContent = 'Conectando con Calyra…';
      try {
        const data = action === 'register'
          ? {name: fields.fullName.value, email: fields.email.value, phone: fields.phone.value, password: fields.password.value}
          : {identifier: fields.identifier.value, password: fields.password.value};
        const auth = await api(action, data);
        storeSession(auth);
        const url = new URL('Perfil-Excellence.html', location.href);
        url.search = location.search;
        location.assign(url.href);
      } catch (error) {
        status.textContent = error.message;
      } finally {
        fields.password.value = '';
        if (fields.confirmation) fields.confirmation.value = '';
        button.disabled = false;
      }
    });
  }
}

async function initProfile() {
  if (!session) { location.replace('Acceso-Excellence.html' + location.search); return; }
  const form = get('booking');
  const service = form.elements.service;
  const day = form.elements.day;
  const editor = get('profile-form');
  const toggle = get('edit-profile');
  const confirm = get('confirm');
  const status = get('booking-status');
  const assessmentButton = document.createElement('button');
  assessmentButton.type = 'button'; assessmentButton.className = 'button';
  assessmentButton.textContent = 'Solicitar valoración de mis fotos'; assessmentButton.hidden = true;
  confirm.before(assessmentButton);
  assessmentButton.onclick = async () => {
    assessmentButton.disabled = true;
    try { state = await api('assessment', {serviceId: service.value}); renderProfile(); await loadAvailability(); }
    catch (error) { status.textContent = error.message; assessmentButton.disabled = false; }
  };
  const inputs = [...document.querySelectorAll('[data-preview]')];
  const photoKeys = ['photo_front','photo_back'];
  const drafts = new Map();
  let busyPhotos = 0;
  let state = await api('profile');
  let quote = null;
  let quoteVersion = 0;
  let requestId = crypto.randomUUID();
  let requestingBooking = false;
  let profileSaved = true;
  get('profile').hidden = false;
  const clock = new Intl.DateTimeFormat('en-GB', {timeZone:'Europe/Madrid',hour:'2-digit',minute:'2-digit'});
  const today = new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
  day.min = today.format(new Date());
  const dialog = get('photo-dialog');
  get('signout').onclick = () => { storeSession(null); location.replace('Acceso-Excellence.html'); };
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  function displayPhoto(input, encoded) {
    const image = get(input.dataset.preview);
    if (encoded) image.src = 'data:image/jpeg;base64,' + encoded;
    else image.removeAttribute('src');
    image.hidden = !encoded;
    image.previousElementSibling.hidden = Boolean(encoded);
    image.parentElement.disabled = !encoded;
  }
  function showEditor(editing) {
    toggle.setAttribute('aria-expanded', String(editing));
    for (const id of ['edit-fields','edit-actions','photo-guide','photo-size-help']) get(id).hidden = !editing;
    inputs.forEach(input => { input.hidden = !editing; });
    drafts.clear();
    inputs.forEach((input, index) => displayPhoto(input, state.customer[photoKeys[index]]));
    editor.elements.fullName.value = state.customer.name || '';
    editor.elements.phone.value = state.customer.phone || '';
    editor.elements.password.value = '';
    editor.elements.confirmation.value = '';
    get('edit-error').textContent = '';
    get('photo-status').textContent = '';
  }
  toggle.onclick = () => {
    if (busyPhotos) return;
    showEditor(get('edit-fields').hidden);
  };
  get('cancel-profile').onclick = () => { if (!busyPhotos) showEditor(false); };
  inputs.forEach((input, index) => {
    const image = get(input.dataset.preview);
    image.parentElement.onclick = () => {
      get('enlarged-photo').src = image.src;
      get('enlarged-photo').alt = image.alt;
      dialog.showModal();
    };
    input.onchange = async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      busyPhotos++;
      input.disabled = true;
      get('save-profile').disabled = true;
      get('photo-status').textContent = 'Preparando foto…';
      try {
        const encoded = await preparePhoto(file);
        drafts.set(photoKeys[index], encoded);
        displayPhoto(input, encoded);
        get('photo-status').textContent = 'Foto preparada. Pulsa Guardar cambios.';
      } catch (error) {
        get('photo-status').textContent = error.message;
      } finally {
        busyPhotos--;
        input.disabled = false;
        get('save-profile').disabled = busyPhotos > 0;
      }
    };
  });
  editor.onsubmit = async event => {
    event.preventDefault();
    if (busyPhotos) return;
    const fields = editor.elements;
    if (fields.password.value !== fields.confirmation.value) { get('edit-error').textContent = 'Las contraseñas tienen que coincidir.'; return; }
    get('save-profile').disabled = true;
    try {
      state = await api('profile', {
        name: fields.fullName.value, phone: fields.phone.value, email: session.email,
        ...Object.fromEntries(drafts),
      });
      if (fields.password.value) {
        const auth = await api('password', {password: fields.password.value});
        storeSession({...session, ...auth});
      }
      get('profile-status').textContent = 'Perfil guardado en Calyra.';
      renderProfile();
      showEditor(false);
      await loadAvailability();
    } catch (error) {
      get('edit-error').textContent = error.message;
    } finally { get('save-profile').disabled = false; }
  };
  function renderProfile() {
    profileSaved = Boolean(state.customer.name && state.customer.phone);
    get('profile-greeting').textContent = state.customer.name ? '¡Hola, ' + state.customer.name + '!' : 'Completa tu perfil para pedir cita.';
    inputs.forEach((input, index) => displayPhoto(input, state.customer[photoKeys[index]]));
    const history = document.querySelector('.history');
    history.hidden = false;
    history.replaceChildren();
    history.previousElementSibling.textContent = state.appointments.length ? 'Tus citas en Excellence.' : 'Todavía no tienes citas.';
    for (const appointment of state.appointments) {
      const row = document.createElement('li');
      const text = document.createElement('span');
      const expiredHold = appointment.payment_status === 'awaiting_payment' && new Date(appointment.hold_expires_at) <= new Date();
      const labels = {pending:expiredHold ? 'Reserva caducada' : 'Pendiente de confirmación', confirmed:'Confirmada', cancelled:'Cancelada', completed:'Realizada'};
      text.textContent = appointment.service_name + ' · ' + dateLabel(appointment.booking_at) + ' · ' + (labels[appointment.status] || appointment.status);
      const paymentLabels = {paid:'pagado',awaiting_payment:expiredHold ? 'sin pagar' : 'pendiente de pago',expired:'pago caducado',refunded:'devuelto',partially_refunded:'con devolución parcial'};
      if (appointment.deposit_cents > 0) text.textContent += ' · Anticipo ' + money(appointment.deposit_cents) + ' ' + (paymentLabels[appointment.payment_status] || 'pendiente');
      if (appointment.stripe_livemode === false) text.textContent += ' · Modo de pruebas';
      if (appointment.payment_status === 'paid' && appointment.status !== 'cancelled') text.textContent += ' · Resto en el salón: ' + money(appointment.remaining_cents ?? appointment.price_cents - appointment.deposit_cents);
      if (appointment.refund_status === 'pending_review') text.textContent += ' · Devolución pendiente de gestión por el salón';
      if (appointment.amount_refunded_cents > 0) text.textContent += ' · Devuelto: ' + money(appointment.amount_refunded_cents);
      row.append(text);
      if (appointment.payment_status === 'awaiting_payment' && appointment.status === 'pending' && !expiredHold) {
        const pay = document.createElement('button');
        pay.type = 'button'; pay.className = 'soft-button'; pay.textContent = 'Pagar anticipo';
        pay.onclick = async () => {
          pay.disabled = true;
          try {
            const result = await api('checkout', {appointmentId: appointment.id});
            if (result.checkoutUrl) openStripeCheckout(result.checkoutUrl);
            else { state = await api('profile'); renderProfile(); }
          } catch (error) { get('profile-status').textContent = error.message; pay.disabled = false; }
        };
        row.append(pay);
      }
      if (new Date(appointment.booking_at) > new Date() && ['pending','confirmed'].includes(appointment.status) && !expiredHold) {
        const cancel = document.createElement('button');
        cancel.className = 'soft-button';
        cancel.type = 'button';
        cancel.textContent = 'Cancelar';
        cancel.onclick = async () => {
          const eligible = new Date() <= new Date(appointment.cancellation_deadline);
          const message = appointment.payment_status === 'paid' && appointment.deposit_cents
            ? eligible ? 'La devolución del anticipo quedará pendiente de gestión por el salón.' : 'La cancelación está fuera de plazo y perderás el anticipo.'
            : 'Se cancelará tu cita y se liberará el horario.';
          if (!window.confirm(message + ' ¿Quieres continuar?')) return;
          cancel.disabled = true;
          try {
            await api('cancel', {appointmentId: appointment.id});
            state = await api('profile');
            renderProfile();
            await loadAvailability();
          } catch (error) { get('profile-status').textContent = error.message; cancel.disabled = false; }
        };
        row.append(cancel);
      }
      history.append(row);
    }
    const currentService = service.value;
    const enabledServices = state.services.filter(item => item.enabled);
    service.replaceChildren(new Option(enabledServices.length ? 'Elige un servicio' : 'Reservas disponibles próximamente', ''));
    for (const item of enabledServices) service.append(new Option(item.name + (item.requires_assessment ? item.assessment_status === 'ready' ? ' · ' + money(item.price_cents) + ' · ' + item.duration_minutes + ' min' : ' · requiere valoración' : ''), item.id));
    service.disabled = !enabledServices.length;
    if (!enabledServices.length) status.textContent = 'El salón está preparando sus servicios y horarios. Podrás pedir cita aquí cuando estén disponibles.';
    service.value = currentService;
    if (!profileSaved) showEditor(true);
  }
  function showQuote() {
    get('estimate').value = quote.durationMinutes + ' min aprox. · ' + money(quote.priceCents);
    const deposit = get('deposit');
    deposit.hidden = quote.depositCents <= 0;
    get('deposit-accept').required = quote.depositCents > 0;
    get('deposit-accept').checked = false;
    get('deposit-reason').textContent = quote.paymentMode === 'test'
      ? 'Modo de pruebas de Stripe: se simula el pago y no se cobra dinero real.'
      : quote.paymentMode === 'unavailable' ? 'El salón todavía no ha activado el pago online. Contacta con Excellence para reservar.'
      : 'Según las condiciones del salón, esta cita requiere un anticipo.';
    get('service-total').textContent = money(quote.priceCents);
    get('deposit-label').textContent = 'Anticipo';
    get('deposit-amount').textContent = money(quote.depositCents);
    confirm.textContent = quote.depositCents > 0 ? 'Continuar al pago' : 'Solicitar cita';
    get('deposit-rest').textContent = money(quote.priceCents - quote.depositCents);
    get('cancellation-policy').textContent = 'Puedes cancelar con al menos ' + quote.cancellationHours + ' horas de antelación para recuperar el anticipo. Si cancelas después o no asistes, perderás el anticipo.';
    get('cancellation-deadline').textContent = '';
  }
  async function loadAvailability() {
    const version = ++quoteVersion;
    quote = null;
    confirm.disabled = true;
    get('times').replaceChildren();
    get('estimate').value = '';
    get('deposit').hidden = true;
    assessmentButton.hidden = true;
    day.disabled = !service.value || !profileSaved || requestingBooking;
    const selectedService = state.services.find(item => item.id === service.value);
    if (selectedService?.requires_assessment && selectedService.assessment_status !== 'ready') {
      day.disabled = true;
      assessmentButton.hidden = false;
      assessmentButton.disabled = selectedService.assessment_status === 'pending';
      assessmentButton.textContent = selectedService.assessment_status === 'pending' ? 'Valoración solicitada' : 'Solicitar valoración de mis fotos';
      status.textContent = selectedService.assessment_status === 'pending'
        ? 'El salón revisará tus fotos y fijará el tiempo y el precio para ti. Vuelve a tu perfil para consultar la valoración.'
        : 'Guarda tus fotos de frente y de detrás y solicita una valoración. El salón fijará el tiempo y el precio antes de que reserves y pagues.';
      return;
    }
    if (!service.value || !day.value || !profileSaved || !day.validity.valid) return;
    status.textContent = 'Consultando la agenda de Calyra…';
    try {
      const result = await api('availability?serviceId=' + encodeURIComponent(service.value) + '&day=' + encodeURIComponent(day.value));
      if (version !== quoteVersion) return;
      quote = result;
      showQuote();
      for (const slot of quote.slots) {
        const label = document.createElement('label');
        const radio = document.createElement('input');
        radio.type = 'radio'; radio.name = 'time'; radio.value = slot; radio.required = true;
        radio.onchange = () => {
          confirm.disabled = quote.paymentMode === 'unavailable';
          get('deposit-accept').checked = false;
          requestId = crypto.randomUUID();
          const deadline = new Date(new Date(slot).getTime() - quote.cancellationHours * 3600000);
          get('cancellation-deadline').textContent = deadline < new Date()
            ? 'El plazo de cancelación con devolución ya ha terminado para esta hora.'
            : 'Puedes cancelar con devolución hasta el ' + dateLabel(deadline) + '.';
        };
        label.append(radio, clock.format(new Date(slot)));
        get('times').append(label);
      }
      status.textContent = quote.slots.length ? '' : 'No hay horas disponibles ese día. Prueba otra fecha.';
    } catch (error) { if (version === quoteVersion) status.textContent = error.message; }
  }
  service.onchange = loadAvailability;
  day.onchange = loadAvailability;
  form.onsubmit = async event => {
    event.preventDefault();
    const start = new FormData(form).get('time');
    if (!start || !quote || requestingBooking) return;
    requestingBooking = true;
    confirm.disabled = true;
    service.disabled = true;
    day.disabled = true;
    try {
      const result = await api('book', {requestId, serviceId: service.value, start, quoteId: quote.quoteId, acceptDeposit: get('deposit-accept').checked});
      if (result.checkoutUrl) {
        status.textContent = 'Tu hora queda retenida temporalmente. Abriendo el pago seguro de Stripe…';
        openStripeCheckout(result.checkoutUrl);
        return;
      }
      state = await api('profile');
      renderProfile();
      await loadAvailability();
      status.textContent = 'Solicitud registrada en la agenda de Calyra. '
        + (result.appointment.payment_status === 'paid' ? 'Anticipo pagado y descontado del total del servicio.' : result.appointment.deposit_cents ? 'El anticipo está pendiente. Revisa tu historial para continuar el pago.' : 'El salón confirmará tu cita.');
    } catch (error) {
      status.textContent = error.message;
      // The hour may have been held before a network interruption. Recover its payment action.
      try { state = await api('profile'); renderProfile(); } catch { /* Keep the original error. */ }
    } finally {
      requestingBooking = false;
      service.disabled = false;
      const selected = state.services.find(item => item.id === service.value);
      day.disabled = !service.value || Boolean(selected?.requires_assessment && selected.assessment_status !== 'ready');
      confirm.disabled = !quote || quote.paymentMode === 'unavailable' || !document.querySelector('#times input:checked');
    }
  };
  renderProfile();
  const params = new URLSearchParams(location.search);
  if ([...service.options].some(option => option.value === params.get('servicio'))) service.value = params.get('servicio');
  day.disabled = !service.value || !profileSaved;
  confirm.textContent = 'Solicitar cita';
  if (service.value) await loadAvailability();
  if (params.get('pago') === 'recibido') {
    get('profile-status').textContent = 'Estamos comprobando tu pago con Stripe. El estado aparecerá en tu historial.';
    const refreshPayment = async () => {
      try {
        state = await api('profile'); renderProfile();
        const pending = state.appointments.some(item => item.payment_status === 'awaiting_payment' && item.status === 'pending');
        get('profile-status').textContent = pending
          ? 'Tu pago sigue pendiente de confirmación. Puedes actualizar el historial en unos instantes.'
          : 'Historial actualizado con el estado recibido de Calyra.';
        return pending;
      } catch { return true; }
    };
    // Redirect parameters are informational; only server records determine whether a payment succeeded.
    for (const delay of [1500, 4000, 9000]) setTimeout(refreshPayment, delay);
  } else if (params.get('pago') === 'cancelado') {
    get('profile-status').textContent = 'Has vuelto sin completar el pago. Puedes retomarlo desde tu historial mientras la hora siga retenida, o cancelar la reserva.';
  }
}

async function preparePhoto(file) {
  if (file.size > 40 * 1024 * 1024) throw Error('Elige una imagen de hasta 40 MB.');
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    for (const edge of [1200, 900, 640]) {
      const canvas = document.createElement('canvas');
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      const context = canvas.getContext('2d', {alpha:false});
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [.84, .68, .5]) {
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
        if (blob && blob.size <= 130000) {
          const data = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
          return data.split(',')[1];
        }
      }
    }
    throw Error('No se pudo reducir la foto. Prueba con otra imagen.');
  } finally { URL.revokeObjectURL(url); }
}

