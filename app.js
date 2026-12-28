
/* ==========================================
   ILUSIONA BOOKING
   BLACK & GOLD BARBER SHOP
   SISTEMA DE RESERVAS
   VERSION 3.2 - DNI Y SLIDER CORREGIDOS
========================================== */

import {
  db,
  collection,
  doc,
  serverTimestamp,
  runTransaction,
  onSnapshot,
  query,
  where
} from "./firebase.js";

/* ==========================================
   1. CONFIGURACIÓN
========================================== */

const CONFIG = {
  negocio: "BLACK & GOLD BARBER SHOP",
  whatsapp: "51930360662",
  moneda: "S/",
  horario: {
    apertura: 9,
    cierre: 20,
    intervalo: 30
  },
  diasAtencion: [1, 2, 3, 4, 5, 6]
};

/* ==========================================
   2. BARBEROS
========================================== */

let BARBERS = [];
let unsubscribeBarbersPublic = null;

/* ==========================================
   3. SERVICIOS
========================================== */

const SERVICES = [
  {
    id: 1,
    nombre: "Corte clásico",
    descripcion: "Corte tradicional y acabado profesional.",
    precio: 20,
    duracion: 30
  },
  {
    id: 2,
    nombre: "Fade / Degradado",
    descripcion: "Degradado preciso y personalizado.",
    precio: 25,
    duracion: 45
  },
  {
    id: 3,
    nombre: "Corte + Barba",
    descripcion: "Corte completo y perfilado de barba.",
    precio: 35,
    duracion: 60
  },
  {
    id: 4,
    nombre: "Arreglo de barba",
    descripcion: "Diseño, perfilado y acabado.",
    precio: 15,
    duracion: 30
  },
  {
    id: 5,
    nombre: "Lavado + Peinado",
    descripcion: "Lavado capilar y peinado profesional.",
    precio: 12,
    duracion: 30
  },
  {
    id: 6,
    nombre: "Corte Premium",
    descripcion: "Corte personalizado y acabado especial.",
    precio: 40,
    duracion: 60
  }
];

/* ==========================================
   4. ESTADO DE LA RESERVA
========================================== */

const booking = {
  step: 1,
  barber: null,
  services: [],
  date: "",
  time: "",
  customer: {
    name: "",
    dni: "",
    phone: ""
  }
};

/* ==========================================
   5. VARIABLES DE CONTROL
========================================== */

let availabilityUnsubscribe = null;
let availabilityKey = "";
let availabilityLoaded = false;
let availabilityError = false;
let occupiedSlots = new Set();

let selectedBarberIndex = 0;

let calendarView = new Date();
calendarView = new Date(
  calendarView.getFullYear(),
  calendarView.getMonth(),
  1
);

let barberSlider = null;
let barberVisual = null;
let touchStartX = 0;
let touchEndX = 0;

let reservationCompleted = false;
let reservationInProgress = false;

const RESERVATION_STORAGE_KEY =
  "blackGoldReservationCompleted";

/* ==========================================
   6. ELEMENTOS DEL DOM
========================================== */

const welcomeScreen =
  document.getElementById("welcomeScreen");

const bookingScreen =
  document.getElementById("bookingScreen");

const startButton =
  document.getElementById("startBooking");

const bookingNavigation =
  document.getElementById("bookingNavigation");

const backButton =
  document.getElementById("backButton");

const nextButton =
  document.getElementById("nextButton");

const serviceList =
  document.getElementById("serviceList");

const serviceTotal =
  document.getElementById("serviceTotal");

const timeGrid =
  document.getElementById("timeGrid");

const progressFill =
  document.getElementById("progressFill");

const progressSteps =
  document.querySelectorAll(".progress-step");

const successScreen =
  document.getElementById("successScreen");

const successHomeButton =
  document.getElementById("successHomeButton");

/* ==========================================
   7. FUNCIONES GENERALES
========================================== */

function money(value) {
  return `${CONFIG.moneda} ${Number(value).toFixed(2)}`;
}

function getLocalDateString(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function formatDate(dateString) {
  if (!dateString) return "-";

  const date = new Date(dateString + "T12:00:00");

  return new Intl.DateTimeFormat("es-PE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric"
  }).format(date);
}

function getSelectedTotal() {
  return booking.services.reduce((total, serviceId) => {
    const service = SERVICES.find(item => item.id === serviceId);
    return total + (service ? service.precio : 0);
  }, 0);
}

function getSelectedDuration() {
  return booking.services.reduce((total, serviceId) => {
    const service = SERVICES.find(item => item.id === serviceId);
    return total + (service ? service.duracion : 0);
  }, 0);
}

/* ==========================================
   8. INICIAR RESERVA
========================================== */

startButton.addEventListener("click", () => {
  if (reservationCompleted || reservationInProgress) return;

  welcomeScreen.classList.add("hidden");
  bookingScreen.classList.remove("hidden");
  bookingNavigation.classList.remove("hidden");

  updateInterface();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

/* ==========================================
   9. CARRUSEL DE BARBEROS
========================================== */

function initializeBarberSlider() {
  if (!BARBERS.length) return;

  barberVisual = document.querySelector(".barber-visual");

  if (!barberVisual) {
    console.error("No se encontró .barber-visual");
    return;
  }

  const existingTrack =
    barberVisual.querySelector(".barber-slider-track");

  if (existingTrack) {
    barberSlider = existingTrack;
  } else {
    const originalImage =
      document.getElementById("barberMainImage");

    if (!originalImage) {
      console.error("No se encontró #barberMainImage");
      return;
    }

    barberSlider = document.createElement("div");
    barberSlider.className = "barber-slider-track";
    barberSlider.setAttribute("aria-live", "off");

    originalImage.replaceWith(barberSlider);
  }

  // La pista se dimensiona según el número de barberos.
  barberSlider.style.display = "flex";
  barberSlider.style.height = "100%";
  barberSlider.style.transition = "transform .55s ease";
  barberSlider.style.willChange = "transform";
  barberSlider.style.flexWrap = "nowrap";
  barberSlider.style.maxWidth = "none";

  // Eventos táctiles registrados una sola vez.
  if (!barberVisual.dataset.sliderEvents) {
    barberVisual.addEventListener("touchstart", event => {
      touchStartX = event.changedTouches[0].screenX;
    }, { passive: true });

    barberVisual.addEventListener("touchend", event => {
      touchEndX = event.changedTouches[0].screenX;
      handleBarberSwipe();
    }, { passive: true });

    barberVisual.setAttribute("tabindex", "0");

    barberVisual.addEventListener("keydown", event => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        changeBarber(selectedBarberIndex + 1);
      }

      if (event.key === "ArrowLeft") {
        event.preventDefault();
        changeBarber(selectedBarberIndex - 1);
      }
    });

    barberVisual.dataset.sliderEvents = "true";
  }
}

function handleBarberSwipe() {
  const difference = touchStartX - touchEndX;

  if (Math.abs(difference) < 45) return;

  if (difference > 0) {
    changeBarber(selectedBarberIndex + 1);
  } else {
    changeBarber(selectedBarberIndex - 1);
  }
}

/* ==========================================
   10. CAMBIAR DE BARBERO
========================================== */

function changeBarber(index) {
  if (!BARBERS.length) return;
  if (index < 0 || index >= BARBERS.length) return;

  selectedBarberIndex = index;

  const barber = BARBERS[index];

  booking.barber = barber.id;
  booking.time = "";

  if (barberSlider) {
    const slideWidth = 100 / BARBERS.length;

    barberSlider.style.transform =
      `translateX(-${index * slideWidth}%)`;
  }

  updateBarberInformation();

  if (booking.date) {
    availabilityKey = "";
    availabilityLoaded = false;
    availabilityError = false;

    if (availabilityUnsubscribe) {
      availabilityUnsubscribe();
      availabilityUnsubscribe = null;
    }

    occupiedSlots = new Set();

    watchAvailability();
    renderTimes();
  }

  updateNextButton();
}

/* ==========================================
   11. DIBUJAR BARBEROS
========================================== */

function renderBarbers() {
  if (!BARBERS.length) {
    const originalImage =
      document.getElementById("barberMainImage");

    if (originalImage) {
      originalImage.style.display = "none";
    }

    if (barberSlider) {
      barberSlider.innerHTML = "";
      barberSlider.style.transform = "translateX(0)";
    }

    selectedBarberIndex = 0;
    booking.barber = null;

    updateBarberInformation();
    return;
  }

  initializeBarberSlider();

  if (!barberSlider) return;

  if (selectedBarberIndex >= BARBERS.length) {
    selectedBarberIndex = 0;
  }

  barberSlider.innerHTML = "";

  // La pista tendrá una pantalla completa por cada barbero.
  barberSlider.style.width = `${BARBERS.length * 100}%`;
  const slideWidth = 100 / BARBERS.length;

  BARBERS.forEach((barber, index) => {
    const image = document.createElement("img");

    image.src = barber.foto || "";
    image.alt = `Fotografía de ${barber.nombre}`;
    image.draggable = false;
    image.loading = index === 0 ? "eager" : "lazy";
    image.decoding = "async";

    // Cada imagen ocupa exactamente el ancho de un escenario.
    image.style.flex = `0 0 ${slideWidth}%`;
    image.style.width = `${slideWidth}%`;
    image.style.height = "100%";
    image.style.objectFit = "cover";
    image.style.display = "block";
    image.style.minWidth = "0";
    image.style.backgroundColor = "#191917";

    image.addEventListener("error", () => {
      console.warn(
        `No se pudo cargar la fotografía de ${barber.nombre}:`,
        barber.foto
      );

      const placeholder = document.createElement("div");
      placeholder.className = "barber-slider-photo-placeholder";
      placeholder.textContent =
        (barber.nombre || "B").trim().charAt(0).toUpperCase();
      placeholder.style.flex = `0 0 ${slideWidth}%`;
      placeholder.style.width = `${slideWidth}%`;
      placeholder.style.height = "100%";
      placeholder.setAttribute("aria-label", `Fotografía no disponible de ${barber.nombre}`);
      image.replaceWith(placeholder);
    }, { once: true });

    barberSlider.appendChild(image);
  });

  barberSlider.style.transform =
    `translateX(-${selectedBarberIndex * slideWidth}%)`;

  updateBarberInformation();
}

/* ==========================================
   12. INFORMACIÓN DEL BARBERO
========================================== */

function updateBarberInformation() {
  const barber = BARBERS[selectedBarberIndex];

  const sideName =
    document.getElementById("barberSideName");

  const mainName =
    document.getElementById("barberMainName");

  const specialty =
    document.getElementById("barberMainSpecialty");

  const position =
    document.getElementById("barberPosition");

  const selectionText =
    document.getElementById("barberSelectionText");

  const selector =
    document.getElementById("barberSelector");

  if (!barber) {
    if (sideName) {
      sideName.textContent = "SIN PROFESIONALES";
    }

    if (mainName) {
      mainName.textContent = "No hay barberos disponibles";
    }

    if (specialty) {
      specialty.textContent =
        "Vuelve a consultar más adelante.";
    }

    if (position) {
      position.textContent = "00 / 00";
    }

    if (selectionText) {
      selectionText.textContent =
        "No hay profesionales disponibles";
    }

    if (selector) {
      selector.innerHTML = "";
    }

    booking.barber = null;
    updateNextButton();
    return;
  }

  if (sideName) {
    sideName.textContent = barber.nombre.toUpperCase();
  }

  if (mainName) {
    mainName.textContent = barber.nombre;
  }

  if (specialty) {
    specialty.textContent = barber.especialidad;
  }

  if (position) {
    position.textContent =
      `${String(selectedBarberIndex + 1).padStart(2, "0")} / ${String(BARBERS.length).padStart(2, "0")}`;
  }

  if (selectionText) {
    selectionText.textContent =
      booking.barber === barber.id
        ? "Profesional seleccionado"
        : "Selecciona tu profesional";
  }

  if (selector) {
    selector.innerHTML = "";

    BARBERS.forEach((item, index) => {
      const button = document.createElement("button");

      button.type = "button";
      button.className = "barber-number";
      button.textContent =
        String(index + 1).padStart(2, "0");

      button.setAttribute(
        "aria-label",
        `Seleccionar a ${item.nombre}`
      );

      button.setAttribute(
        "aria-pressed",
        String(index === selectedBarberIndex)
      );

      if (index === selectedBarberIndex) {
        button.classList.add("selected");
      }

      button.addEventListener("click", () => {
        changeBarber(index);
      });

      selector.appendChild(button);
    });
  }
}

/* ==========================================
   13. ESCUCHAR BARBEROS DE FIRESTORE
========================================== */

function watchPublicBarbers() {
  if (unsubscribeBarbersPublic) {
    unsubscribeBarbersPublic();
  }

  unsubscribeBarbersPublic = onSnapshot(
    collection(db, "barbers"),

    snapshot => {
      console.log(
        "BARBEROS RECIBIDOS DE FIRESTORE:",
        snapshot.docs.map(item => ({
          id: item.id,
          datos: item.data()
        }))
      );

      const previousBarberId = booking.barber;

      BARBERS = snapshot.docs
        .map(document => {
          const data = document.data();

          return {
            id: Number(document.id),
            nombre: data.name || "Barbero",
            especialidad: data.specialty || "",
            foto: data.photoURL || "",
            activo: data.active === true
          };
        })
        .filter(barber =>
          Number.isInteger(barber.id) && barber.activo
        )
        .sort((a, b) => a.id - b.id);

      const selectedStillActive = BARBERS.some(
        barber => barber.id === previousBarberId
      );

      if (
        previousBarberId !== null &&
        !selectedStillActive
      ) {
        booking.barber = null;
        booking.time = "";
        selectedBarberIndex = 0;

        if (availabilityUnsubscribe) {
          availabilityUnsubscribe();
          availabilityUnsubscribe = null;
        }

        availabilityKey = "";
        availabilityLoaded = false;
        availabilityError = false;
        occupiedSlots = new Set();

        if (booking.step > 1) {
          booking.step = 1;

          alert(
            "El profesional seleccionado ya no está disponible. Selecciona otro barbero para continuar."
          );

          updateInterface();
        }
      } else if (previousBarberId !== null) {
        const newIndex = BARBERS.findIndex(
          barber => barber.id === previousBarberId
        );

        selectedBarberIndex =
          newIndex >= 0 ? newIndex : 0;
      } else {
        selectedBarberIndex = 0;
      }

      renderBarbers();

      if (booking.date && booking.barber) {
        watchAvailability();
      } else {
        if (availabilityUnsubscribe) {
          availabilityUnsubscribe();
          availabilityUnsubscribe = null;
        }

        availabilityKey = "";
        availabilityLoaded = false;
        availabilityError = false;
        occupiedSlots = new Set();
      }

      if (booking.step === 3) {
        renderTimes();
      }

      updateNextButton();
    },

    error => {
      console.error(
        "ERROR REAL DE FIRESTORE AL CARGAR BARBEROS:",
        error
      );

      BARBERS = [];
      booking.barber = null;

      renderBarbers();

      const mainName =
        document.getElementById("barberMainName");

      if (mainName) {
        mainName.textContent =
          "No se pudo cargar el equipo";
      }
    }
  );
}

/* ==========================================
   14. MOSTRAR SERVICIOS
========================================== */

function renderServices() {
  serviceList.innerHTML = "";

  SERVICES.forEach(service => {
    const selected =
      booking.services.includes(service.id);

    const card = document.createElement("button");

    card.type = "button";

    card.className =
      `service-card ${selected ? "selected" : ""}`;

    card.innerHTML = `
      <div class="service-left">
        <span class="service-check">
          ${selected ? "✓" : ""}
        </span>

        <div class="service-info">
          <h4>${service.nombre}</h4>
          <p>
            ${service.descripcion} · ${service.duracion} min
          </p>
        </div>
      </div>

      <span class="service-price">
        ${money(service.precio)}
      </span>
    `;

    card.setAttribute(
      "aria-pressed",
      String(selected)
    );

    card.addEventListener("click", () => {
      if (booking.services.includes(service.id)) {
        booking.services =
          booking.services.filter(id => id !== service.id);
      } else {
        booking.services.push(service.id);
      }

      booking.time = "";

      renderServices();
      updateServiceTotal();

      if (booking.date) {
        renderTimes();
      }

      updateNextButton();
    });

    serviceList.appendChild(card);
  });

  updateServiceTotal();
}

function updateServiceTotal() {
  serviceTotal.textContent =
    money(getSelectedTotal());
}

/* ==========================================
   15. CALENDARIO
========================================== */

function initializeCalendar() {
  const today = new Date();

  calendarView = new Date(
    today.getFullYear(),
    today.getMonth(),
    1
  );

  booking.date = "";
  booking.time = "";

  renderCalendar();
  renderTimes();
}

function renderCalendar() {
  const daysContainer =
    document.getElementById("calendarDays");

  const monthTitle =
    document.getElementById("calendarMonthTitle");

  const selectedDateText =
    document.getElementById("selectedDateText");

  if (
    !daysContainer ||
    !monthTitle ||
    !selectedDateText
  ) return;

  const today = new Date();

  const year = calendarView.getFullYear();
  const month = calendarView.getMonth();

  const firstDay = new Date(year, month, 1);
  const lastDay = new Date(year, month + 1, 0);

  const todayString = getLocalDateString(today);

  monthTitle.textContent =
    new Intl.DateTimeFormat("es-PE", {
      month: "long",
      year: "numeric"
    }).format(calendarView);

  daysContainer.innerHTML = "";

  const startingDay =
    (firstDay.getDay() + 6) % 7;

  for (let i = 0; i < startingDay; i++) {
    const empty = document.createElement("div");
    empty.className = "calendar-day empty";
    daysContainer.appendChild(empty);
  }

  for (
    let day = 1;
    day <= lastDay.getDate();
    day++
  ) {
    const date = new Date(year, month, day);
    const dateString = getLocalDateString(date);

    const isToday = dateString === todayString;
    const isPast = dateString < todayString;

    const isClosed =
      !CONFIG.diasAtencion.includes(date.getDay());

    const button = document.createElement("button");

    button.type = "button";
    button.className = "calendar-day";
    button.textContent = day;

    if (isToday) button.classList.add("today");

    if (booking.date === dateString) {
      button.classList.add("selected");
    }

    if (isClosed) {
      button.classList.add("closed-day");
    }

    button.disabled = isPast || isClosed;

    button.setAttribute(
      "aria-label",
      `Seleccionar ${formatDate(dateString)}`
    );

    button.setAttribute(
      "aria-pressed",
      String(booking.date === dateString)
    );

    button.addEventListener("click", () => {
      booking.date = dateString;
      booking.time = "";

      availabilityKey = "";
      availabilityLoaded = false;
      availabilityError = false;

      if (availabilityUnsubscribe) {
        availabilityUnsubscribe();
        availabilityUnsubscribe = null;
      }

      occupiedSlots = new Set();

      renderCalendar();
      renderTimes();
      updateNextButton();
    });

    daysContainer.appendChild(button);
  }

  selectedDateText.textContent =
    booking.date
      ? formatDate(booking.date)
      : "Selecciona un día";

  const currentMonth = new Date(
    today.getFullYear(),
    today.getMonth(),
    1
  );

  document.getElementById("prevMonth").disabled =
    calendarView <= currentMonth;

  document.getElementById("nextMonth").disabled = false;
}

/* ==========================================
   16. NAVEGACIÓN DEL CALENDARIO
========================================== */

document.getElementById("prevMonth").addEventListener("click", () => {
  calendarView = new Date(
    calendarView.getFullYear(),
    calendarView.getMonth() - 1,
    1
  );

  renderCalendar();
});

document.getElementById("nextMonth").addEventListener("click", () => {
  calendarView = new Date(
    calendarView.getFullYear(),
    calendarView.getMonth() + 1,
    1
  );

  renderCalendar();
});

/* ==========================================
   17. DISPONIBILIDAD EN TIEMPO REAL
========================================== */

function watchAvailability() {
  if (!booking.date || !booking.barber) return;

  const key = `${booking.barber}_${booking.date}`;

  if (
    availabilityKey === key &&
    availabilityUnsubscribe
  ) {
    return;
  }

  if (availabilityUnsubscribe) {
    availabilityUnsubscribe();
    availabilityUnsubscribe = null;
  }

  availabilityKey = key;
  availabilityLoaded = false;
  availabilityError = false;
  occupiedSlots = new Set();

  timeGrid.innerHTML = `
    <p class="time-placeholder">
      Consultando horarios disponibles...
    </p>
  `;

  const slotsQuery = query(
    collection(db, "bookingSlots"),
    where("date", "==", booking.date)
  );

  availabilityUnsubscribe = onSnapshot(
    slotsQuery,

    snapshot => {
      occupiedSlots = new Set();

      snapshot.forEach(slot => {
        const data = slot.data();

        if (Number(data.barberId) === Number(booking.barber)) {
          occupiedSlots.add(data.blockStart);
        }
      });

      availabilityLoaded = true;
      availabilityError = false;

      renderTimes();
      updateNextButton();
    },

    error => {
      console.error(
        "Error consultando disponibilidad:",
        error
      );

      availabilityLoaded = false;
      availabilityError = true;
      availabilityUnsubscribe = null;
      availabilityKey = "";

      timeGrid.innerHTML = `
        <p class="time-placeholder">
          No se pudo consultar la disponibilidad.
          Vuelve a seleccionar la fecha para intentarlo nuevamente.
        </p>
      `;

      updateNextButton();
    }
  );
}

function isTimeOccupied(startMinutes, duration) {
  const blockCount = Math.ceil(
    duration / CONFIG.horario.intervalo
  );

  for (let i = 0; i < blockCount; i++) {
    const blockStart =
      startMinutes + (i * CONFIG.horario.intervalo);

    if (occupiedSlots.has(blockStart)) {
      return true;
    }
  }

  return false;
}

/* ==========================================
   18. HORARIOS DISPONIBLES
========================================== */

function renderTimes() {
  timeGrid.innerHTML = "";

  if (!booking.date) {
    timeGrid.innerHTML = `
      <p class="time-placeholder">
        Primero selecciona una fecha en el calendario.
      </p>
    `;

    updateNextButton();
    return;
  }

  if (!booking.barber) {
    timeGrid.innerHTML = `
      <p class="time-placeholder">
        Primero selecciona un barbero.
      </p>
    `;

    updateNextButton();
    return;
  }

  if (availabilityError) {
    timeGrid.innerHTML = `
      <p class="time-placeholder">
        No se pudo consultar la disponibilidad.
        Vuelve a seleccionar la fecha para intentarlo nuevamente.
      </p>
    `;

    updateNextButton();
    return;
  }

  watchAvailability();

  if (!availabilityLoaded) {
    timeGrid.innerHTML = `
      <p class="time-placeholder">
        Consultando horarios disponibles...
      </p>
    `;

    updateNextButton();
    return;
  }

  const selectedDate = new Date(
    booking.date + "T12:00:00"
  );

  if (!CONFIG.diasAtencion.includes(selectedDate.getDay())) {
    booking.time = "";

    timeGrid.innerHTML = `
      <p class="time-placeholder">
        No tenemos atención este día.
      </p>
    `;

    updateNextButton();
    return;
  }

  const duration = getSelectedDuration();

  if (duration <= 0) {
    booking.time = "";

    timeGrid.innerHTML = `
      <p class="time-placeholder">
        Selecciona primero los servicios que deseas.
      </p>
    `;

    updateNextButton();
    return;
  }

  const now = new Date();
  const todayString = getLocalDateString(now);

  let availableCount = 0;
  let occupiedCount = 0;

  const fragment = document.createDocumentFragment();

  for (
    let hour = CONFIG.horario.apertura;
    hour < CONFIG.horario.cierre;
    hour++
  ) {
    for (
      let minute = 0;
      minute < 60;
      minute += CONFIG.horario.intervalo
    ) {
      const start = hour * 60 + minute;
      const end = start + duration;

      if (end > CONFIG.horario.cierre * 60) {
        continue;
      }

      const time =
        `${String(hour).padStart(2, "0")}:` +
        `${String(minute).padStart(2, "0")}`;

      const selectedDateTime = new Date(
        `${booking.date}T${time}:00`
      );

      const isToday = booking.date === todayString;

      const isPast =
        isToday && selectedDateTime <= now;

      const isOccupied =
        isTimeOccupied(start, duration);

      const button = document.createElement("button");

      button.type = "button";
      button.className = "time-slot";

      button.textContent = isOccupied
        ? `${time} · OCUPADO`
        : time;

      button.disabled = isPast || isOccupied;

      if (isOccupied) {
        button.classList.add("occupied");
        occupiedCount++;
      } else if (!isPast) {
        availableCount++;
      }

      if (
        booking.time === time &&
        !isOccupied &&
        !isPast
      ) {
        button.classList.add("selected");
      }

      button.setAttribute(
        "aria-pressed",
        String(
          booking.time === time &&
          !isOccupied &&
          !isPast
        )
      );

      button.addEventListener("click", () => {
        if (isOccupied || isPast) return;

        booking.time = time;

        renderTimes();
        updateNextButton();
      });

      fragment.appendChild(button);
    }
  }

  timeGrid.appendChild(fragment);

  if (booking.time) {
    const [selectedHour, selectedMinute] =
      booking.time.split(":").map(Number);

    const selectedStart =
      selectedHour * 60 + selectedMinute;

    const selectedIsPast =
      booking.date === todayString &&
      new Date(`${booking.date}T${booking.time}:00`) <= now;

    if (
      isTimeOccupied(selectedStart, duration) ||
      selectedIsPast
    ) {
      booking.time = "";
    }
  }

  if (availableCount === 0 && occupiedCount === 0) {
    timeGrid.innerHTML = `
      <p class="time-placeholder">
        No hay horarios disponibles para esta fecha.
      </p>
    `;
  }

  updateNextButton();
}

/* ==========================================
   19. ACTUALIZAR INTERFAZ
========================================== */

function updateInterface() {
  document.querySelectorAll(".booking-step").forEach(step => {
    step.classList.add("hidden");
  });

  const currentStep =
    document.getElementById(`step${booking.step}`);

  if (!currentStep) return;

  currentStep.classList.remove("hidden");

  progressFill.style.width =
    `${((booking.step - 1) / 3) * 100}%`;

  progressSteps.forEach((step, index) => {
    step.classList.remove("active", "completed");

    if (index + 1 < booking.step) {
      step.classList.add("completed");
    }

    if (index + 1 === booking.step) {
      step.classList.add("active");
    }
  });

  backButton.style.visibility =
    booking.step === 1 ? "hidden" : "visible";

  nextButton.innerHTML =
    booking.step === 4
      ? `CONFIRMAR RESERVA <span>↗</span>`
      : `CONTINUAR <span>→</span>`;

  if (booking.step === 1) {
    renderBarbers();
  }

  if (booking.step === 2) {
    renderServices();
  }

  if (booking.step === 3) {
    renderCalendar();
    renderTimes();
  }

  if (booking.step === 4) {
    renderSummary();
  }

  updateNextButton();
}

/* ==========================================
   20. VALIDAR CONTINUACIÓN
========================================== */

function updateNextButton() {
  let valid = false;

  switch (booking.step) {
    case 1:
      valid =
        booking.barber !== null &&
        BARBERS.some(item => item.id === booking.barber);
      break;

    case 2:
      valid = booking.services.length > 0;
      break;

    case 3:
      valid =
        booking.date !== "" &&
        booking.time !== "" &&
        availabilityLoaded &&
        !availabilityError;
      break;

    case 4:
      valid = true;
      break;
  }

  nextButton.disabled = !valid || reservationInProgress;

  nextButton.style.opacity =
    valid && !reservationInProgress ? "1" : ".45";

  nextButton.style.cursor =
    valid && !reservationInProgress ? "pointer" : "not-allowed";
}

/* ==========================================
   21. SIGUIENTE PASO
========================================== */

nextButton.addEventListener("click", () => {
  if (reservationInProgress) return;

  if (booking.step === 1 && !booking.barber) {
    alert("Selecciona un barbero para continuar.");
    return;
  }

  if (booking.step === 2 && booking.services.length === 0) {
    alert("Selecciona al menos un servicio.");
    return;
  }

  if (booking.step === 3) {
    if (!booking.date || !booking.time) {
      alert("Selecciona una fecha y un horario.");
      return;
    }

    if (!availabilityLoaded || availabilityError) {
      alert("No se ha podido verificar la disponibilidad. Inténtalo nuevamente.");
      return;
    }

    const selectedDateTime = new Date(
      `${booking.date}T${booking.time}:00`
    );

    if (selectedDateTime <= new Date()) {
      alert("Este horario ya pasó. Selecciona otro.");

      booking.time = "";

      renderTimes();
      updateNextButton();
      return;
    }

    const selectedStart =
      selectedDateTime.getHours() * 60 +
      selectedDateTime.getMinutes();

    if (isTimeOccupied(selectedStart, getSelectedDuration())) {
      alert("Este horario ya no está disponible. Selecciona otro.");

      booking.time = "";

      renderTimes();
      updateNextButton();
      return;
    }
  }

  if (booking.step === 4) {
    sendWhatsApp();
    return;
  }

  booking.step++;

  updateInterface();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

/* ==========================================
   22. VOLVER AL PASO ANTERIOR
========================================== */

backButton.addEventListener("click", () => {
  if (booking.step <= 1 || reservationInProgress) return;

  booking.step--;

  updateInterface();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

/* ==========================================
   23. RESUMEN DE LA RESERVA
========================================== */

function renderSummary() {
  const barber = BARBERS.find(
    item => item.id === booking.barber
  );

  document.getElementById("summaryBarber").textContent =
    barber ? barber.nombre : "-";

  document.getElementById("summaryDate").textContent =
    formatDate(booking.date);

  document.getElementById("summaryTime").textContent =
    booking.time || "-";

  const summaryServices =
    document.getElementById("summaryServices");

  summaryServices.innerHTML = "";

  booking.services.forEach(serviceId => {
    const service = SERVICES.find(
      item => item.id === serviceId
    );

    if (!service) return;

    const row = document.createElement("div");
    row.className = "summary-service-row";

    const name = document.createElement("span");
    name.textContent = service.nombre;

    const price = document.createElement("strong");
    price.textContent = money(service.precio);

    row.append(name, price);
    summaryServices.appendChild(row);
  });

  document.getElementById("summaryTotal").textContent =
    money(getSelectedTotal());
}

/* ==========================================
   24. VALIDAR CLIENTE
========================================== */

function validateCustomer() {
  const name =
    document.getElementById("customerName").value.trim();

  const dni =
    document.getElementById("customerDNI").value.trim();

  const phone =
    document.getElementById("customerPhone").value.trim();

  if (name.length < 3) {
    alert("Ingresa tu nombre completo.");
    document.getElementById("customerName").focus();
    return false;
  }

  if (!/^[0-9]{8}$/.test(dni)) {
    alert("El DNI debe contener exactamente 8 dígitos.");
    document.getElementById("customerDNI").focus();
    return false;
  }

  if (!/^[0-9]{9,15}$/.test(phone)) {
    alert("Ingresa un número de WhatsApp válido.");
    document.getElementById("customerPhone").focus();
    return false;
  }

  booking.customer.name = name;
  booking.customer.dni = dni;
  booking.customer.phone = phone;

  return true;
}

/* ==========================================
   25. PANTALLA DE RESERVA CONFIRMADA
========================================== */

function showReservationSuccess(data) {
  reservationCompleted = true;

  try {
    sessionStorage.setItem(
      RESERVATION_STORAGE_KEY,
      JSON.stringify(data)
    );
  } catch (error) {
    console.warn("No se pudo guardar la sesión:", error);
  }

  welcomeScreen.classList.add("hidden");
  bookingScreen.classList.add("hidden");
  bookingNavigation.classList.add("hidden");

  successScreen.classList.remove("hidden");

  document.getElementById("successBookingCode").textContent =
    data.appointmentId;

  document.getElementById("successBarber").textContent =
    data.barber;

  document.getElementById("successDate").textContent =
    data.date;

  document.getElementById("successTime").textContent =
    data.time;

  document.getElementById("successDuration").textContent =
    `${data.duration} minutos`;

  document.getElementById("successTotal").textContent =
    money(data.total);

  const servicesContainer =
    document.getElementById("successServices");

  servicesContainer.innerHTML = "";

  data.services.forEach(service => {
    const row = document.createElement("div");
    row.className = "success-service-row";

    const name = document.createElement("span");
    name.textContent = service.name;

    const price = document.createElement("strong");
    price.textContent = money(service.price);

    row.append(name, price);
    servicesContainer.appendChild(row);
  });

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function restoreReservationSuccess() {
  try {
    const saved = sessionStorage.getItem(
      RESERVATION_STORAGE_KEY
    );

    if (!saved) return false;

    const data = JSON.parse(saved);

    if (
      !data ||
      !data.appointmentId ||
      !Array.isArray(data.services)
    ) {
      sessionStorage.removeItem(RESERVATION_STORAGE_KEY);
      return false;
    }

    showReservationSuccess(data);
    return true;

  } catch (error) {
    console.error(
      "Error recuperando la confirmación:",
      error
    );

    return false;
  }
}

/* ==========================================
   26. VOLVER AL INICIO
========================================== */

successHomeButton.addEventListener("click", () => {
  successScreen.classList.add("hidden");
  welcomeScreen.classList.remove("hidden");

  reservationCompleted = false;
  reservationInProgress = false;

  sessionStorage.removeItem(RESERVATION_STORAGE_KEY);

  startButton.disabled = false;
  startButton.style.opacity = "1";
  startButton.style.cursor = "pointer";

  booking.step = 1;
  booking.barber = null;
  booking.services = [];
  booking.date = "";
  booking.time = "";

  booking.customer = {
    name: "",
    dni: "",
    phone: ""
  };

  document.getElementById("customerName").value = "";
  document.getElementById("customerDNI").value = "";
  document.getElementById("customerPhone").value = "";

  selectedBarberIndex = 0;

  if (availabilityUnsubscribe) {
    availabilityUnsubscribe();
    availabilityUnsubscribe = null;
  }

  availabilityKey = "";
  availabilityLoaded = false;
  availabilityError = false;
  occupiedSlots = new Set();

  initializeCalendar();

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
});

/* ==========================================
   27. GUARDAR RESERVA Y WHATSAPP
========================================== */

async function sendWhatsApp() {
  if (reservationCompleted || reservationInProgress) return;

  if (!validateCustomer()) return;

  const barber = BARBERS.find(
    item => item.id === booking.barber
  );

  if (!barber) {
    alert("No se encontró el profesional seleccionado.");
    return;
  }

  if (
    !booking.date ||
    !booking.time ||
    !booking.services.length
  ) {
    alert("Revisa los datos de tu reserva.");
    return;
  }

  if (!availabilityLoaded || availabilityError) {
    alert("No se ha podido comprobar la disponibilidad. Inténtalo nuevamente.");
    return;
  }

  const selectedServices = booking.services
    .map(serviceId =>
      SERVICES.find(item => item.id === serviceId)
    )
    .filter(Boolean);

  if (selectedServices.length !== booking.services.length) {
    alert("Uno de los servicios seleccionados ya no está disponible.");
    return;
  }

  const duration = getSelectedDuration();
  const total = getSelectedTotal();

  const [hour, minute] =
    booking.time.split(":").map(Number);

  const startMinutes = hour * 60 + minute;
  const endMinutes = startMinutes + duration;

  const openMinutes = CONFIG.horario.apertura * 60;
  const closeMinutes = CONFIG.horario.cierre * 60;

  if (
    duration <= 0 ||
    startMinutes < openMinutes ||
    endMinutes > closeMinutes
  ) {
    alert(
      "El horario seleccionado no permite completar estos servicios."
    );
    return;
  }

  const selectedDateTime = new Date(
    `${booking.date}T${booking.time}:00`
  );

  if (selectedDateTime <= new Date()) {
    alert("Este horario ya pasó. Selecciona otro.");
    booking.time = "";
    renderTimes();
    updateNextButton();
    return;
  }

  // Abrir ventana durante la interacción del usuario.
  const whatsappWindow =
    window.open("about:blank", "_blank");

  const buttonText = nextButton.innerHTML;

  reservationInProgress = true;
  nextButton.disabled = true;
  nextButton.textContent = "REGISTRANDO RESERVA...";

  try {
    const appointmentRef =
      doc(collection(db, "appointments"));

    const appointmentId = appointmentRef.id;

    const blockCount = Math.ceil(
      duration / CONFIG.horario.intervalo
    );

    const slotIds = [];

    for (let i = 0; i < blockCount; i++) {
      const blockStart =
        startMinutes + (i * CONFIG.horario.intervalo);

      const dateCompact =
        booking.date.replaceAll("-", "");

      slotIds.push(
        `b${barber.id}_${dateCompact}_${blockStart}`
      );
    }

    const slotRefs = slotIds.map(slotId =>
      doc(db, "bookingSlots", slotId)
    );

    const customerReservationRef = doc(
      db,
      "customerReservations",
      booking.customer.dni
    );

    const appointmentData = {
      customerName: booking.customer.name,
      dni: booking.customer.dni,
      customerPhone: booking.customer.phone,

      barberId: barber.id,
      barberName: barber.nombre,

      serviceIds: selectedServices.map(
        service => service.id
      ),

      services: selectedServices.map(service => ({
        id: service.id,
        name: service.nombre,
        price: service.precio,
        duration: service.duracion
      })),

      total,
      durationMinutes: duration,

      date: booking.date,
      time: booking.time,

      startMinutes,
      endMinutes,

      slotIds,

      status: "confirmed",
      createdAt: serverTimestamp()
    };

    await runTransaction(db, async transaction => {
      // Todas las lecturas se realizan antes de escribir.
      const slotSnapshots = [];

      for (const slotRef of slotRefs) {
        slotSnapshots.push(
          await transaction.get(slotRef)
        );
      }

      // Consultar el bloqueo correspondiente a este DNI.
      const customerSnapshot =
        await transaction.get(customerReservationRef);

      if (customerSnapshot.exists()) {
        throw new Error("DNI_RESERVATION_EXISTS");
      }

      // Verificar que ningún bloque esté ocupado.
      if (slotSnapshots.some(snapshot => snapshot.exists())) {
        throw new Error("HORARIO_OCUPADO");
      }

      // Crear bloqueos de horario.
      slotRefs.forEach((slotRef, index) => {
        transaction.set(slotRef, {
          appointmentId,
          barberId: barber.id,
          date: booking.date,
          blockStart:
            startMinutes +
            (index * CONFIG.horario.intervalo),
          createdAt: serverTimestamp()
        });
      });

      // Crear bloqueo único del DNI.
      transaction.set(customerReservationRef, {
        appointmentId,
        createdAt: serverTimestamp()
      });

      // Crear la cita confirmada.
      transaction.set(
        appointmentRef,
        appointmentData
      );
    });

    // La reserva quedó registrada correctamente.
    const successData = {
      appointmentId,
      barber: barber.nombre,
      date: formatDate(booking.date),
      time: booking.time,
      duration,
      total,
      services: selectedServices.map(service => ({
        name: service.nombre,
        price: service.precio
      }))
    };

    reservationInProgress = false;

    showReservationSuccess(successData);

    // Preparar mensaje de WhatsApp.
    const servicesText = selectedServices
      .map(service =>
        `• ${service.nombre}: ${money(service.precio)}`
      )
      .join("\n");

    const message = `¡Hola! He realizado una reserva en ${CONFIG.negocio}.

*DATOS DEL CLIENTE*
Nombre: ${booking.customer.name}
WhatsApp: ${booking.customer.phone}

*DETALLES DE LA CITA*
Código de reserva: ${appointmentId}
Barbero: ${barber.nombre}
Fecha: ${formatDate(booking.date)}
Hora: ${booking.time}

*SERVICIOS*
${servicesText}

*DURACIÓN ESTIMADA: ${duration} minutos*
*TOTAL: ${money(total)}*

¡Mi reserva ya quedó registrada y confirmada en el sistema!
Quedo atento a cualquier indicación. ¡Gracias!`;

    const whatsappURL =
      `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(message)}`;

    if (whatsappWindow && !whatsappWindow.closed) {
      whatsappWindow.location.href = whatsappURL;
    } else {
      window.location.href = whatsappURL;
    }

  } catch (error) {
    console.error("Error registrando reserva:", error);

    reservationInProgress = false;

    if (whatsappWindow && !whatsappWindow.closed) {
      whatsappWindow.close();
    }

    if (error.message === "HORARIO_OCUPADO") {
      alert(
        "Lo sentimos, este horario acaba de ser reservado por otra persona. Selecciona otro horario."
      );

      booking.time = "";

      renderTimes();
      updateNextButton();

    } else if (error.message === "DNI_RESERVATION_EXISTS") {
      alert(
        "Este DNI ya tiene una reserva activa. Si consideras que es un error, comunícate con BLACK & GOLD."
      );

    } else if (error.code === "permission-denied") {
      console.error(
        "Firestore rechazó la operación por permisos. Revisa las reglas y las validaciones de la transacción.",
        error
      );

      alert(
        "No se pudo completar la reserva por un problema de permisos de Firebase. Inténtalo más tarde o comunícate con BLACK & GOLD."
      );

    } else {
      alert(
        "No se pudo registrar tu reserva. Comprueba tu conexión e inténtalo nuevamente."
      );
    }

  } finally {
    nextButton.innerHTML = buttonText;
    updateNextButton();
  }
}

/* ==========================================
   28. INICIALIZAR APLICACIÓN
========================================== */

function initializeApp() {
  if (restoreReservationSuccess()) {
    console.log("Reserva confirmada recuperada.");
    return;
  }

  // Primero escuchar Firestore.
  // El carrusel se crea cuando llegan los barberos.
  watchPublicBarbers();

  initializeCalendar();

  updateInterface();

  console.log(
    "ILUSIONA BOOKING V3.2 - Aplicación iniciada correctamente."
  );
}

// EJECUTAR LA APLICACIÓN.
initializeApp();
