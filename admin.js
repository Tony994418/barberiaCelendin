
import {
  auth,
  db,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  doc,
  getDoc,
  collection,
  onSnapshot,
  runTransaction,
  serverTimestamp
} from "./firebase.js";

/* ==========================================
   ILUSIONA BOOKING
   BLACK & GOLD BARBER SHOP
   ADMINISTRACIÓN
   FOTOGRAFÍAS MEDIANTE URL DE GITHUB
========================================== */

/* ==========================================
   1. ELEMENTOS Y VARIABLES
========================================== */

const $ = id => document.getElementById(id);

const loginScreen = $("loginScreen");
const adminPanel = $("adminPanel");
const loginForm = $("loginForm");
const loginButton = $("loginButton");
const loginError = $("loginError");
const logoutButton = $("logoutButton");
const adminEmail = $("adminEmail");

const calendarDays = $("calendarDays");
const calendarMonthTitle = $("calendarMonthTitle");
const selectedDateTitle = $("selectedDateTitle");
const selectedDateCount = $("selectedDateCount");
const selectedDayAppointments = $("selectedDayAppointments");
const barberFilter = $("barberFilter");

const appointmentModal = $("appointmentModal");
const appointmentModalContent = $("appointmentModalContent");
const appointmentModalActions = $("appointmentModalActions");

let unsubscribeAppointments = null;
let appointments = [];

let explicitLoginInProgress = false;
let pageAuthorized = false;
let logoutInProgress = false;

let calendarView = new Date();
let selectedDate = getTodayString();
let selectedAppointmentId = null;

let unsubscribeBarbers = null;
let barbers = [];
let barberSaveInProgress = false;

const STATUS = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  attended: "Atendida",
  cancelled: "Cancelada",
  no_show: "No asistió"
};

const MONTHS = [
  "enero", "febrero", "marzo", "abril",
  "mayo", "junio", "julio", "agosto",
  "septiembre", "octubre", "noviembre", "diciembre"
];

/* ==========================================
   2. UTILIDADES
========================================== */

function showLogin(message = "") {
  loginScreen.hidden = false;
  adminPanel.hidden = true;
  loginError.textContent = message;
}

function formatMoney(value) {
  return "S/ " + Number(value || 0).toFixed(2);
}

function formatDate(dateString) {
  if (!dateString) return "—";

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return date.toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function formatLongDate(dateString) {
  if (!dateString) return "—";

  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);

  return date.toLocaleDateString("es-PE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  });
}

function getTodayString() {
  const now = new Date();

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function dateToString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function getStatusLabel(status) {
  return STATUS[status] || "Desconocido";
}

function getServicesText(appointment) {
  if (Array.isArray(appointment.services)) {
    return appointment.services
      .map(service => service.name)
      .filter(Boolean)
      .join(", ");
  }

  return "—";
}

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[character]);
}

function getBarberId(appointment) {
  return String(appointment.barberId ?? "");
}

function getFilteredAppointments() {
  const selectedBarber = barberFilter.value;

  return appointments.filter(appointment => {
    if (selectedBarber === "all") return true;
    return getBarberId(appointment) === selectedBarber;
  });
}

function sortAppointments(data) {
  return [...data].sort((a, b) => {
    const dateA = `${a.date || ""} ${a.time || ""}`;
    const dateB = `${b.date || ""} ${b.time || ""}`;
    return dateA.localeCompare(dateB);
  });
}

/* ==========================================
   3. VERIFICAR ADMINISTRADOR
========================================== */

async function verifyAdmin(user) {
  const adminRef = doc(db, "admins", user.uid);
  const snapshot = await getDoc(adminRef);

  if (!snapshot.exists()) return false;

  const data = snapshot.data();

  return data.role === "admin" && data.active === true;
}

function showAdmin(user) {
  pageAuthorized = true;

  loginScreen.hidden = true;
  adminPanel.hidden = false;

  adminEmail.textContent = user.email || "Cuenta administradora";

  const today = new Date();

  $("todayDate").textContent = today.toLocaleDateString("es-PE", {
    day: "2-digit",
    month: "long",
    year: "numeric"
  });

  calendarView = new Date(
    today.getFullYear(),
    today.getMonth(),
    1
  );

  selectedDate = getTodayString();

  renderCalendar();
  startListeningAppointments();

  initializeInitialBarbers()
    .then(() => {
      startListeningBarbers();
    })
    .catch(error => {
      console.error("Error inicializando barberos:", error);

      showBarberMessage(
        "No se pudo preparar la colección de barberos. Comprueba los permisos de Firestore.",
        "error"
      );
    });
}

/* ==========================================
   4. ESCUCHA EN TIEMPO REAL
========================================== */

function startListeningAppointments() {
  if (unsubscribeAppointments) return;

  const appointmentsRef = collection(db, "appointments");

  unsubscribeAppointments = onSnapshot(
    appointmentsRef,

    snapshot => {
      appointments = snapshot.docs.map(document => ({
        id: document.id,
        ...document.data()
      }));

      appointments = sortAppointments(appointments);

      updateBarberFilter();
      renderCalendar();
      renderSelectedDay();
      renderAppointments();
      updateDashboard();

      if (selectedAppointmentId) {
        const current = appointments.find(
          item => item.id === selectedAppointmentId
        );

        if (current) {
          renderAppointmentModal(current);
        } else {
          closeAppointmentModal();
        }
      }
    },

    error => {
      console.error("Error cargando reservas:", error);

      $("appointmentsContainer").textContent =
        "No se pudieron cargar las reservas. Comprueba los permisos de Firestore.";

      $("recentAppointments").textContent =
        "No se pudieron cargar las reservas.";

      selectedDayAppointments.textContent =
        "No se pudieron cargar las citas de este día.";
    }
  );
}

function stopListeningAppointments() {
  if (unsubscribeAppointments) {
    unsubscribeAppointments();
    unsubscribeAppointments = null;
  }

  appointments = [];
  selectedAppointmentId = null;

  closeAppointmentModal();
  stopListeningBarbers();
}

/* ==========================================
   5. FILTRO DE BARBEROS
========================================== */

function updateBarberFilter() {
  const currentValue = barberFilter.value || "all";
  const barberMap = new Map();

  barbers.forEach(barber => {
    barberMap.set(
      String(barber.id),
      barber.name || "Barbero"
    );
  });

  appointments.forEach(appointment => {
    const id = getBarberId(appointment);

    if (id && !barberMap.has(id)) {
      barberMap.set(
        id,
        appointment.barberName || `Barbero ${id}`
      );
    }
  });

  barberFilter.innerHTML =
    '<option value="all">Todos los barberos</option>';

  [...barberMap.entries()]
    .sort((a, b) => a[1].localeCompare(b[1], "es"))
    .forEach(([id, name]) => {
      const option = document.createElement("option");
      option.value = id;
      option.textContent = name;
      barberFilter.appendChild(option);
    });

  barberFilter.value = [...barberFilter.options].some(
    option => option.value === currentValue
  ) ? currentValue : "all";
}

/* ==========================================
   6. GESTIÓN DE BARBEROS
========================================== */

const INITIAL_BARBERS = [
  {
    id: 1,
    name: "Alexander",
    specialty: "Especialista en fades",
    photoURL: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=1000&q=90"
  },
  {
    id: 2,
    name: "Sebastián",
    specialty: "Cortes clásicos y modernos",
    photoURL: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=1000&q=90"
  },
  {
    id: 3,
    name: "Gabriel",
    specialty: "Especialista en barba y estilismo",
    photoURL: "https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=1000&q=90"
  }
];

function showBarberMessage(message, type = "success") {
  const element = $("barbersMessage");
  if (!element) return;

  element.textContent = message;
  element.className = `barbers-message ${type}`;
  element.hidden = false;

  window.clearTimeout(showBarberMessage.timeout);

  showBarberMessage.timeout = window.setTimeout(() => {
    element.hidden = true;
  }, 4500);
}

async function initializeInitialBarbers() {
  for (const barber of INITIAL_BARBERS) {
    const barberRef = doc(db, "barbers", String(barber.id));

    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(barberRef);

      if (snapshot.exists()) return;

      transaction.set(barberRef, {
        name: barber.name,
        specialty: barber.specialty,
        photoURL: barber.photoURL,
        active: true,
        sortOrder: barber.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    });
  }
}

function startListeningBarbers() {
  if (unsubscribeBarbers) return;

  const barbersRef = collection(db, "barbers");

  unsubscribeBarbers = onSnapshot(
    barbersRef,

    snapshot => {
      barbers = snapshot.docs.map(item => ({
        id: Number(item.id),
        documentId: item.id,
        ...item.data()
      }));

      barbers.sort((a, b) => {
        return Number(a.sortOrder || a.id) -
          Number(b.sortOrder || b.id);
      });

      renderBarbersAdmin();
      updateBarberFilter();
    },

    error => {
      console.error("Error escuchando barberos:", error);

      showBarberMessage(
        "No se pudo cargar el equipo. Revisa las reglas de Firestore.",
        "error"
      );
    }
  );
}

function stopListeningBarbers() {
  if (unsubscribeBarbers) {
    unsubscribeBarbers();
    unsubscribeBarbers = null;
  }

  barbers = [];
}

function renderBarbersAdmin() {
  const container = $("barbersGrid");
  if (!container) return;

  container.innerHTML = "";

  if (!barbers.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";

    const title = document.createElement("strong");
    title.textContent = "No hay barberos registrados";

    const description = document.createElement("p");
    description.textContent =
      "Utiliza el botón Agregar barbero para registrar el primero.";

    empty.append(title, description);
    container.appendChild(empty);
    return;
  }

  barbers.forEach(barber => {
    const card = document.createElement("article");
    card.className = "barber-admin-card";

    const image = document.createElement("img");
    image.className = "barber-admin-photo";
    image.alt = `Fotografía de ${barber.name}`;
    image.loading = "lazy";

    if (barber.photoURL) {
      image.src = barber.photoURL;

      image.addEventListener("error", () => {
        const placeholder = document.createElement("div");
        placeholder.className = "barber-admin-photo-placeholder";
        placeholder.textContent =
          (barber.name || "B").trim().charAt(0).toUpperCase();

        image.replaceWith(placeholder);
      }, { once: true });

    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "barber-admin-photo-placeholder";
      placeholder.textContent =
        (barber.name || "B").trim().charAt(0).toUpperCase();

      image.replaceWith(placeholder);
    }

    const content = document.createElement("div");
    content.className = "barber-admin-content";

    const heading = document.createElement("div");
    heading.className = "barber-admin-heading";

    const name = document.createElement("h3");
    name.textContent = barber.name || "Sin nombre";

    const status = document.createElement("span");
    status.className = barber.active
      ? "barber-status active"
      : "barber-status inactive";

    status.textContent = barber.active ? "Activo" : "Inactivo";

    heading.append(name, status);

    const specialty = document.createElement("p");
    specialty.textContent =
      barber.specialty || "Sin descripción";

    const identifier = document.createElement("small");
    identifier.textContent = `Código de barbero: ${barber.id}`;

    const actions = document.createElement("div");
    actions.className = "barber-admin-actions";

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "secondary-button";
    editButton.textContent = "Editar";

    editButton.addEventListener("click", () => {
      openBarberModal(barber);
    });

    const toggleButton = document.createElement("button");
    toggleButton.type = "button";

    toggleButton.className = barber.active
      ? "danger-button"
      : "primary-button";

    toggleButton.textContent = barber.active
      ? "Desactivar"
      : "Activar";

    toggleButton.addEventListener("click", () => {
      toggleBarberStatus(barber);
    });

    actions.append(editButton, toggleButton);

    content.append(heading, specialty, identifier, actions);

    card.append(image, content);
    container.appendChild(card);
  });
}

/* ==========================================
   7. FORMULARIO DE BARBEROS
   FOTOGRAFÍAS MEDIANTE URL DE GITHUB
========================================== */

function openBarberModal(barber = null) {
  $("barberForm").reset();

  $("barberEditingId").value = barber ? String(barber.id) : "";

  $("barberModalTitle").textContent = barber
    ? "Editar barbero"
    : "Agregar barbero";

  $("barberNameInput").value = barber?.name || "";
  $("barberSpecialtyInput").value = barber?.specialty || "";
  $("barberPhotoInput").value = barber?.photoURL || "";

  $("barberActiveInput").checked = barber
    ? barber.active === true
    : true;

  $("saveBarberButton").textContent = barber
    ? "Guardar cambios"
    : "Guardar barbero";

  updateBarberPhotoPreview();

  $("barberModal").hidden = false;
  document.body.classList.add("modal-open");
}

function closeBarberModal() {
  $("barberModal").hidden = true;
  document.body.classList.remove("modal-open");
}

function renderPhotoPreview(source, message = "Vista previa de fotografía") {
  const preview = $("barberPhotoPreview");

  if (!preview) return;

  preview.innerHTML = "";

  if (!source) {
    const text = document.createElement("span");
    text.textContent = message;
    preview.appendChild(text);
    return;
  }

  const image = document.createElement("img");
  image.src = source;
  image.alt = "Vista previa de fotografía";

  image.onerror = () => {
    preview.innerHTML = "";

    const text = document.createElement("span");
    text.textContent = "No se pudo cargar esta imagen";
    preview.appendChild(text);
  };

  preview.appendChild(image);
}

function updateBarberPhotoPreview() {
  const photoInput = $("barberPhotoInput");

  if (!photoInput) return;

  renderPhotoPreview(photoInput.value.trim());
}

/* ==========================================
   8. OBTENER SIGUIENTE ID DE BARBERO
========================================== */

async function getNextBarberId() {
  const counterRef = doc(db, "counters", "barbers");

  return await runTransaction(db, async transaction => {
    const counterSnapshot = await transaction.get(counterRef);

    const highestExistingId = barbers.reduce(
      (maximum, barber) => Math.max(maximum, Number(barber.id) || 0),
      0
    );

    const currentCounter = counterSnapshot.exists()
      ? Number(counterSnapshot.data().lastId || 0)
      : 0;

    const nextId = Math.max(
      highestExistingId,
      currentCounter,
      3
    ) + 1;

    transaction.set(counterRef, {
      lastId: nextId,
      updatedAt: serverTimestamp()
    });

    return nextId;
  });
}

/* ==========================================
   9. EVENTOS DEL FORMULARIO
========================================== */

$("addBarberButton").addEventListener("click", () => {
  openBarberModal();
});

$("closeBarberModal").addEventListener(
  "click",
  closeBarberModal
);

$("cancelBarberForm").addEventListener(
  "click",
  closeBarberModal
);

$("barberPhotoInput").addEventListener("input", () => {
  updateBarberPhotoPreview();
});

/* ==========================================
   10. GUARDAR BARBERO
========================================== */

$("barberForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (barberSaveInProgress) return;

  const name = $("barberNameInput").value.trim();
  const specialty = $("barberSpecialtyInput").value.trim();
  const enteredPhotoURL = $("barberPhotoInput").value.trim();
  const active = $("barberActiveInput").checked;
  const editingId = $("barberEditingId").value;

  if (name.length < 2) {
    alert("Ingresa un nombre válido.");
    $("barberNameInput").focus();
    return;
  }

  if (enteredPhotoURL) {
    try {
      const photoURL = new URL(enteredPhotoURL);

      if (photoURL.protocol !== "https:") {
        throw new Error("URL_INVALIDA");
      }

    } catch {
      alert("Ingresa una dirección HTTPS válida para la fotografía.");
      $("barberPhotoInput").focus();
      return;
    }
  }

  barberSaveInProgress = true;

  const saveButton = $("saveBarberButton");
  saveButton.disabled = true;
  saveButton.textContent = "Guardando...";

  try {
    const barberId = editingId
      ? Number(editingId)
      : await getNextBarberId();

    const data = {
      name,
      specialty,
      photoURL: enteredPhotoURL,
      photoPath: "",
      active,
      updatedAt: serverTimestamp()
    };

    if (editingId) {
      const barberRef = doc(db, "barbers", editingId);

      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(barberRef);

        if (!snapshot.exists()) {
          throw new Error("BARBER_NOT_FOUND");
        }

        transaction.update(barberRef, data);
      });

      showBarberMessage(
        "Los datos del barbero fueron actualizados."
      );

    } else {
      const barberRef = doc(db, "barbers", String(barberId));

      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(barberRef);

        if (snapshot.exists()) {
          throw new Error("BARBER_ID_EXISTS");
        }

        transaction.set(barberRef, {
          ...data,
          sortOrder: barberId,
          createdAt: serverTimestamp()
        });
      });

      showBarberMessage(
        "El nuevo barbero fue registrado correctamente."
      );
    }

    closeBarberModal();

  } catch (error) {
    console.error("Error guardando barbero:", error);

    if (error.message === "BARBER_NOT_FOUND") {
      showBarberMessage(
        "No se encontró el perfil que deseas editar.",
        "error"
      );

    } else if (error.message === "BARBER_ID_EXISTS") {
      showBarberMessage(
        "El código de barbero ya existe. Inténtalo nuevamente.",
        "error"
      );

    } else {
      showBarberMessage(
        "No se pudo guardar el barbero. Comprueba la conexión y los permisos de Firebase.",
        "error"
      );
    }

  } finally {
    barberSaveInProgress = false;
    saveButton.disabled = false;

    saveButton.textContent = editingId
      ? "Guardar cambios"
      : "Guardar barbero";
  }
});

/* ==========================================
   11. ACTIVAR / DESACTIVAR BARBERO
========================================== */

async function toggleBarberStatus(barber) {
  const nextStatus = !barber.active;

  const message = nextStatus
    ? `¿Deseas activar a ${barber.name}? Volverá a aparecer en las reservas.`
    : `¿Deseas desactivar a ${barber.name}? Ya no estará disponible para nuevas reservas.`;

  if (!confirm(message)) return;

  try {
    const barberRef = doc(db, "barbers", barber.documentId);

    await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(barberRef);

      if (!snapshot.exists()) {
        throw new Error("BARBER_NOT_FOUND");
      }

      transaction.update(barberRef, {
        active: nextStatus,
        updatedAt: serverTimestamp()
      });
    });

    showBarberMessage(
      nextStatus
        ? `${barber.name} está activo nuevamente.`
        : `${barber.name} fue desactivado correctamente.`
    );

  } catch (error) {
    console.error("Error cambiando estado del barbero:", error);

    showBarberMessage(
      "No se pudo actualizar el estado del barbero.",
      "error"
    );
  }
}

/* ==========================================
   12. CALENDARIO MENSUAL
========================================== */

function renderCalendar() {
  const year = calendarView.getFullYear();
  const month = calendarView.getMonth();

  calendarMonthTitle.textContent =
    `${MONTHS[month]} ${year}`;

  calendarDays.innerHTML = "";

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const mondayOffset = (firstDay.getDay() + 6) % 7;

  const totalCells = Math.ceil(
    (mondayOffset + lastDay.getDate()) / 7
  ) * 7;

  const filtered = getFilteredAppointments();

  const counts = new Map();

  filtered.forEach(appointment => {
    if (!appointment.date || appointment.status === "cancelled") {
      return;
    }

    counts.set(
      appointment.date,
      (counts.get(appointment.date) || 0) + 1
    );
  });

  const today = getTodayString();

  for (let index = 0; index < totalCells; index++) {
    const dayNumber = index - mondayOffset + 1;

    const cell = document.createElement("button");
    cell.type = "button";
    cell.className = "calendar-day";

    if (dayNumber < 1 || dayNumber > lastDay.getDate()) {
      cell.classList.add("calendar-day-outside");
      cell.disabled = true;

      const outsideDate = document.createElement("span");
      outsideDate.className = "calendar-day-number";

      outsideDate.textContent = dayNumber < 1
        ? new Date(year, month, 0).getDate() + dayNumber
        : dayNumber - lastDay.getDate();

      cell.appendChild(outsideDate);
      calendarDays.appendChild(cell);
      continue;
    }

    const date = new Date(year, month, dayNumber);
    const dateString = dateToString(date);
    const count = counts.get(dateString) || 0;

    cell.dataset.date = dateString;

    cell.setAttribute(
      "aria-label",
      `${formatLongDate(dateString)}. ${count} reservas activas`
    );

    if (dateString === today) {
      cell.classList.add("calendar-day-today");
    }

    if (dateString === selectedDate) {
      cell.classList.add("calendar-day-selected");
    }

    const number = document.createElement("span");
    number.className = "calendar-day-number";
    number.textContent = dayNumber;

    cell.appendChild(number);

    if (count > 0) {
      cell.classList.add("calendar-day-has-appointments");

      const indicator = document.createElement("span");
      indicator.className = "calendar-day-indicator";
      indicator.textContent = count > 9 ? "9+" : String(count);

      cell.appendChild(indicator);
    }

    cell.addEventListener("click", () => {
      selectedDate = dateString;
      renderCalendar();
      renderSelectedDay();
    });

    calendarDays.appendChild(cell);
  }
}

$("prevMonth").addEventListener("click", () => {
  calendarView = new Date(
    calendarView.getFullYear(),
    calendarView.getMonth() - 1,
    1
  );

  renderCalendar();
});

$("nextMonth").addEventListener("click", () => {
  calendarView = new Date(
    calendarView.getFullYear(),
    calendarView.getMonth() + 1,
    1
  );

  renderCalendar();
});

$("todayCalendarButton").addEventListener("click", () => {
  const today = new Date();

  calendarView = new Date(
    today.getFullYear(),
    today.getMonth(),
    1
  );

  selectedDate = getTodayString();

  renderCalendar();
  renderSelectedDay();
});

barberFilter.addEventListener("change", () => {
  renderCalendar();
  renderSelectedDay();
});

/* ==========================================
   13. RESERVAS DEL DÍA SELECCIONADO
========================================== */

function renderSelectedDay() {
  selectedDateTitle.textContent = formatLongDate(selectedDate);

  const dailyAppointments = getFilteredAppointments()
    .filter(appointment => appointment.date === selectedDate);

  const activeCount = dailyAppointments.filter(
    appointment => appointment.status !== "cancelled"
  ).length;

  selectedDateCount.textContent =
    `${activeCount} reserva${activeCount === 1 ? "" : "s"} activa${activeCount === 1 ? "" : "s"} · ${dailyAppointments.length} registro${dailyAppointments.length === 1 ? "" : "s"} en total`;

  selectedDayAppointments.innerHTML = "";

  if (!dailyAppointments.length) {
    const empty = document.createElement("div");
    empty.className = "table-empty";

    const title = document.createElement("strong");
    title.textContent = "No hay reservas este día";

    const description = document.createElement("p");
    description.textContent =
      "Cuando un cliente reserve esta fecha, su cita aparecerá aquí.";

    empty.append(title, description);
    selectedDayAppointments.appendChild(empty);
    return;
  }

  dailyAppointments.forEach(appointment => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "daily-appointment-card";

    const top = document.createElement("div");
    top.className = "daily-appointment-top";

    const time = document.createElement("strong");
    time.className = "daily-appointment-time";
    time.textContent = appointment.time || "Hora no indicada";

    const status = document.createElement("span");
    status.className =
      `status-badge status-${appointment.status || "unknown"}`;

    status.textContent = getStatusLabel(appointment.status);

    top.append(time, status);

    const customer = document.createElement("strong");
    customer.className = "daily-appointment-customer";
    customer.textContent = appointment.customerName || "Cliente";

    const details = document.createElement("span");
    details.className = "daily-appointment-details";

    details.textContent =
      `${appointment.barberName || "Sin barbero"} · ${getServicesText(appointment)}`;

    const footer = document.createElement("span");
    footer.className = "daily-appointment-footer";
    footer.textContent = formatMoney(appointment.total);

    card.append(top, customer, details, footer);

    card.addEventListener("click", () => {
      openAppointmentModal(appointment.id);
    });

    selectedDayAppointments.appendChild(card);
  });
}

/* ==========================================
   14. RESUMEN DEL PANEL
========================================== */

function updateDashboard() {
  const today = getTodayString();

  const todayAppointments = appointments.filter(item =>
    item.date === today && item.status !== "cancelled"
  );

  const upcomingAppointments = appointments.filter(item =>
    item.date >= today &&
    ["pending", "confirmed"].includes(item.status)
  );

  const dailyRevenue = todayAppointments
    .filter(item => item.status === "attended")
    .reduce((sum, item) => sum + Number(item.total || 0), 0);

  $("statToday").textContent = todayAppointments.length;
  $("statUpcoming").textContent = upcomingAppointments.length;
  $("statRevenue").textContent = formatMoney(dailyRevenue);

  const recent = [...appointments]
    .sort((a, b) => {
      const dateA = `${a.date || ""} ${a.time || ""}`;
      const dateB = `${b.date || ""} ${b.time || ""}`;
      return dateB.localeCompare(dateA);
    })
    .slice(0, 5);

  renderTable($("recentAppointments"), recent, true);
}

/* ==========================================
   15. HISTORIAL COMPLETO
========================================== */

function renderAppointments() {
  $("appointmentsCount").textContent =
    `${appointments.length} reserva${appointments.length === 1 ? "" : "s"} registrada${appointments.length === 1 ? "" : "s"}`;

  renderTable(
    $("appointmentsContainer"),
    [...appointments].reverse(),
    false
  );
}

function renderTable(container, data, compact) {
  container.innerHTML = "";

  if (!data.length) {
    const empty = document.createElement("div");
    empty.className = "table-empty";

    const title = document.createElement("strong");
    title.textContent = "Todavía no hay reservas";

    const description = document.createElement("p");
    description.textContent =
      "Cuando un cliente registre una cita, aparecerá aquí automáticamente.";

    empty.append(title, description);
    container.appendChild(empty);
    return;
  }

  const wrapper = document.createElement("div");
  wrapper.className = "table-scroll";

  const table = document.createElement("table");
  table.className = "appointments-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");

  const columns = compact
    ? ["Fecha / Hora", "Cliente", "Barbero", "Estado"]
    : ["Fecha / Hora", "Cliente", "Barbero", "Servicios", "Total", "Estado", "Acciones"];

  columns.forEach(label => {
    const th = document.createElement("th");
    th.textContent = label;
    headerRow.appendChild(th);
  });

  thead.appendChild(headerRow);

  const tbody = document.createElement("tbody");

  data.forEach(appointment => {
    const row = document.createElement("tr");

    const dateCell = document.createElement("td");

    dateCell.innerHTML = `
      <strong>${escapeHTML(formatDate(appointment.date))}</strong>
      <small>${escapeHTML(appointment.time || "—")}</small>
    `;

    const customerCell = document.createElement("td");

    customerCell.innerHTML = `
      <strong class="customer-name"></strong>
      <small class="customer-phone"></small>
    `;

    customerCell.querySelector(".customer-name").textContent =
      appointment.customerName || "Cliente";

    customerCell.querySelector(".customer-phone").textContent =
      appointment.customerPhone || "";

    const barberCell = document.createElement("td");
    barberCell.textContent = appointment.barberName || "—";

    row.append(dateCell, customerCell, barberCell);

    if (!compact) {
      const servicesCell = document.createElement("td");
      servicesCell.textContent = getServicesText(appointment);

      const totalCell = document.createElement("td");
      totalCell.textContent = formatMoney(appointment.total);

      row.append(servicesCell, totalCell);
    }

    const statusCell = document.createElement("td");
    const statusBadge = document.createElement("span");

    statusBadge.className =
      `status-badge status-${appointment.status || "unknown"}`;

    statusBadge.textContent = getStatusLabel(appointment.status);

    statusCell.appendChild(statusBadge);
    row.appendChild(statusCell);

    if (!compact) {
      const actionsCell = document.createElement("td");
      actionsCell.className = "actions-cell";

      if (appointment.status === "confirmed") {
        [
          ["attended", "Atendida"],
          ["no_show", "No asistió"],
          ["cancelled", "Cancelar"]
        ].forEach(([status, label]) => {
          const button = document.createElement("button");

          button.type = "button";
          button.className = `action-button action-${status}`;
          button.textContent = label;

          button.addEventListener("click", () => {
            changeAppointmentStatus(appointment.id, status);
          });

          actionsCell.appendChild(button);
        });

      } else if (appointment.status === "pending") {
        [
          ["confirmed", "Confirmar"],
          ["cancelled", "Cancelar"]
        ].forEach(([status, label]) => {
          const button = document.createElement("button");

          button.type = "button";
          button.className = `action-button action-${status}`;
          button.textContent = label;

          button.addEventListener("click", () => {
            changeAppointmentStatus(appointment.id, status);
          });

          actionsCell.appendChild(button);
        });

      } else {
        const finished = document.createElement("span");
        finished.className = "finished-label";
        finished.textContent = "Sin acciones";

        actionsCell.appendChild(finished);
      }

      row.appendChild(actionsCell);
    }

    tbody.appendChild(row);
  });

  table.append(thead, tbody);
  wrapper.appendChild(table);
  container.appendChild(wrapper);
}

/* ==========================================
   16. DETALLE DE LA RESERVA
========================================== */

function openAppointmentModal(appointmentId) {
  const appointment = appointments.find(
    item => item.id === appointmentId
  );

  if (!appointment) return;

  selectedAppointmentId = appointmentId;

  renderAppointmentModal(appointment);

  appointmentModal.hidden = false;
  document.body.classList.add("modal-open");
}

function renderAppointmentModal(appointment) {
  $("modalAppointmentTitle").textContent =
    appointment.customerName || "Reserva";

  appointmentModalContent.innerHTML = "";

  const details = [
    ["Cliente", appointment.customerName || "—"],
    ["DNI", appointment.dni || "—"],
    ["Teléfono", appointment.customerPhone || "—"],
    ["Fecha", formatLongDate(appointment.date)],
    ["Hora", appointment.time || "—"],
    ["Barbero", appointment.barberName || "—"],
    ["Servicios", getServicesText(appointment)],
    ["Total", formatMoney(appointment.total)],
    ["Estado", getStatusLabel(appointment.status)]
  ];

  details.forEach(([label, value]) => {
    const item = document.createElement("div");
    item.className = "modal-detail-row";

    const heading = document.createElement("span");
    heading.textContent = label;

    const content = document.createElement("strong");
    content.textContent = value;

    item.append(heading, content);
    appointmentModalContent.appendChild(item);
  });

  appointmentModalActions.innerHTML = "";

  const actions = [];

  if (appointment.status === "confirmed") {
    actions.push(
      ["attended", "Marcar como atendida"],
      ["no_show", "Cliente no asistió"],
      ["cancelled", "Cancelar reserva"]
    );
  }

  if (appointment.status === "pending") {
    actions.push(
      ["confirmed", "Confirmar reserva"],
      ["cancelled", "Cancelar reserva"]
    );
  }

  if (!actions.length) {
    const message = document.createElement("p");
    message.className = "modal-finished-message";
    message.textContent = "Esta reserva ya tiene un estado final.";

    appointmentModalActions.appendChild(message);
    return;
  }

  actions.forEach(([status, label]) => {
    const button = document.createElement("button");

    button.type = "button";
    button.className = `modal-action modal-action-${status}`;
    button.textContent = label;

    button.addEventListener("click", async () => {
      await changeAppointmentStatus(appointment.id, status);
    });

    appointmentModalActions.appendChild(button);
  });
}

function closeAppointmentModal() {
  appointmentModal.hidden = true;
  document.body.classList.remove("modal-open");
  selectedAppointmentId = null;
}

$("closeAppointmentModal").addEventListener(
  "click",
  closeAppointmentModal
);

$("modalBackdrop").addEventListener(
  "click",
  closeAppointmentModal
);

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !appointmentModal.hidden) {
    closeAppointmentModal();
  }
});

/* ==========================================
   17. CAMBIAR ESTADO DE UNA RESERVA
========================================== */

async function changeAppointmentStatus(appointmentId, newStatus) {
  const appointment = appointments.find(
    item => item.id === appointmentId
  );

  if (!appointment) return;

  if (!Object.hasOwn(STATUS, newStatus)) {
    alert("Estado no válido.");
    return;
  }

  if (appointment.status === "cancelled") {
    alert("Esta reserva ya fue cancelada.");
    return;
  }

  const confirmationMessages = {
    confirmed: "¿Deseas confirmar esta reserva?",
    attended: "¿Marcar esta reserva como atendida?",
    no_show: "¿Marcar al cliente como no asistió?",
    cancelled:
      "¿Estás seguro de cancelar esta reserva? El horario quedará disponible."
  };

  if (!confirm(confirmationMessages[newStatus])) return;

  try {
    const appointmentRef = doc(
      db,
      "appointments",
      appointmentId
    );

    await runTransaction(db, async transaction => {
      const appointmentSnapshot =
        await transaction.get(appointmentRef);

      if (!appointmentSnapshot.exists()) {
        throw new Error("RESERVA_NO_EXISTE");
      }

      const current = appointmentSnapshot.data();

      if (current.status === "cancelled") {
        throw new Error("RESERVA_CANCELADA");
      }

      const slotIds = newStatus === "cancelled"
        ? (Array.isArray(current.slotIds) ? current.slotIds : [])
        : [];

      const slotRefs = slotIds.map(slotId =>
        doc(db, "bookingSlots", slotId)
      );

      const slotSnapshots = [];

      for (const slotRef of slotRefs) {
        slotSnapshots.push(await transaction.get(slotRef));
      }

      let customerReservationRef = null;
      let customerReservationSnapshot = null;

      if (/^[0-9]{8}$/.test(current.dni || "")) {
        customerReservationRef = doc(
          db,
          "customerReservations",
          current.dni
        );

        customerReservationSnapshot =
          await transaction.get(customerReservationRef);
      }

      transaction.update(appointmentRef, {
        status: newStatus,
        updatedAt: serverTimestamp()
      });

      if (newStatus === "cancelled") {
        slotSnapshots.forEach((snapshot, index) => {
          if (
            snapshot.exists() &&
            snapshot.data().appointmentId === appointmentId
          ) {
            transaction.delete(slotRefs[index]);
          }
        });
      }

      if (
        ["cancelled", "attended", "no_show"].includes(newStatus) &&
        customerReservationRef &&
        customerReservationSnapshot &&
        customerReservationSnapshot.exists() &&
        customerReservationSnapshot.data().appointmentId === appointmentId
      ) {
        transaction.delete(customerReservationRef);
      }
    });

    closeAppointmentModal();

  } catch (error) {
    console.error("Error actualizando reserva:", error);

    if (error.message === "RESERVA_CANCELADA") {
      alert("Esta reserva ya había sido cancelada.");

    } else if (error.message === "RESERVA_NO_EXISTE") {
      alert("La reserva ya no existe.");

    } else {
      alert("No se pudo actualizar la reserva. Inténtalo nuevamente.");
    }
  }
}

/* ==========================================
   18. ACTUALIZACIÓN MANUAL
========================================== */

$("refreshAppointments").addEventListener("click", () => {
  renderCalendar();
  renderSelectedDay();
  renderAppointments();
  updateDashboard();
});

/* ==========================================
   19. INICIAR SESIÓN
========================================== */

loginForm.addEventListener("submit", async event => {
  event.preventDefault();

  if (explicitLoginInProgress) return;

  const email = $("email").value.trim();
  const password = $("password").value;

  loginError.textContent = "";
  loginButton.disabled = true;
  loginButton.textContent = "Verificando acceso...";

  explicitLoginInProgress = true;

  try {
    const credential = await signInWithEmailAndPassword(
      auth,
      email,
      password
    );

    const authorized = await verifyAdmin(credential.user);

    if (!authorized) {
      pageAuthorized = false;

      await signOut(auth);

      showLogin("Tu cuenta no tiene permisos de administrador.");
      return;
    }

    showAdmin(credential.user);

  } catch (error) {
    console.error("Error de acceso:", error);

    pageAuthorized = false;

    let message = "No se pudo iniciar sesión. Inténtalo nuevamente.";

    if (
      error.code === "auth/invalid-credential" ||
      error.code === "auth/wrong-password" ||
      error.code === "auth/user-not-found"
    ) {
      message = "Correo o contraseña incorrectos.";

    } else if (error.code === "auth/invalid-email") {
      message = "El correo electrónico no tiene un formato válido.";

    } else if (error.code === "auth/too-many-requests") {
      message = "Demasiados intentos. Espera un momento.";

    } else if (error.code === "auth/network-request-failed") {
      message = "Comprueba tu conexión a internet.";

    } else if (error.code === "auth/invalid-api-key") {
      message = "La configuración de Firebase no es válida.";
    }

    showLogin(message);

  } finally {
    explicitLoginInProgress = false;
    loginButton.disabled = false;
    loginButton.textContent = "Iniciar sesión";
  }
});

/* ==========================================
   20. CONTROL DE SESIÓN AL CARGAR
========================================== */

onAuthStateChanged(auth, async user => {
  if (explicitLoginInProgress || logoutInProgress) return;

  if (!user) {
    if (!pageAuthorized) {
      stopListeningAppointments();
      showLogin();
    }

    return;
  }

  if (!pageAuthorized) {
    stopListeningAppointments();
    showLogin();

    try {
      await signOut(auth);
    } catch (error) {
      console.error(
        "No se pudo limpiar la sesión anterior:",
        error
      );
    }
  }
});

/* ==========================================
   21. CERRAR SESIÓN
========================================== */

logoutButton.addEventListener("click", async () => {
  if (logoutInProgress) return;

  logoutInProgress = true;
  pageAuthorized = false;

  logoutButton.disabled = true;

  try {
    stopListeningAppointments();

    await signOut(auth);

    loginForm.reset();
    showLogin();

    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });

  } catch (error) {
    console.error("Error cerrando sesión:", error);
    alert("No se pudo cerrar la sesión.");

  } finally {
    logoutInProgress = false;
    logoutButton.disabled = false;
  }
});

/* ==========================================
   22. NAVEGACIÓN DEL PANEL
========================================== */

const navigationButtons = document.querySelectorAll(".nav-item");
const sections = document.querySelectorAll(".content-section");

const sectionTitles = {
  dashboard: "Resumen general",
  appointments: "Gestión de reservas",
  barbers: "Gestión de barberos",
  settings: "Configuración del negocio"
};

navigationButtons.forEach(button => {
  button.addEventListener("click", () => {
    const sectionName = button.dataset.section;

    navigationButtons.forEach(item => {
      item.classList.toggle("active", item === button);
    });

    sections.forEach(section => {
      section.classList.toggle(
        "active",
        section.id === `section-${sectionName}`
      );
    });

    $("pageTitle").textContent =
      sectionTitles[sectionName] || "Administración";

    if (sectionName === "appointments") {
      renderCalendar();
      renderSelectedDay();
    }
  });
});

/* ==========================================
   23. ESTADO INICIAL
========================================== */

showLogin();
