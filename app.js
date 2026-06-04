"use strict";

const DB_NAME = "revisitas-db";
const DB_VERSION = 1;
const NEARBY_RADIUS_M = 500;
const REQUIRED_ACCURACY_M = 25;
const DAY_MS = 24 * 60 * 60 * 1000;

let db;
let capturedLocation = null;
let selectedVisitPerson = null;
let selectedDetailPerson = null;
let peopleCache = [];
let visitsCache = [];

const el = {
  refreshNearbyBtn: document.querySelector("#refreshNearbyBtn"),
  goNewBtn: document.querySelector("#goNewBtn"),
  locationStatus: document.querySelector("#locationStatus"),
  nearbyList: document.querySelector("#nearbyList"),
  personForm: document.querySelector("#personForm"),
  nameInput: document.querySelector("#nameInput"),
  houseInput: document.querySelector("#houseInput"),
  streetInput: document.querySelector("#streetInput"),
  notesInput: document.querySelector("#notesInput"),
  captureGpsBtn: document.querySelector("#captureGpsBtn"),
  gpsStatus: document.querySelector("#gpsStatus"),
  statsGrid: document.querySelector("#statsGrid"),
  overdueList: document.querySelector("#overdueList"),
  searchInput: document.querySelector("#searchInput"),
  exportBtn: document.querySelector("#exportBtn"),
  importInput: document.querySelector("#importInput"),
  peopleList: document.querySelector("#peopleList"),
  visitDialog: document.querySelector("#visitDialog"),
  visitForm: document.querySelector("#visitForm"),
  visitTitle: document.querySelector("#visitTitle"),
  visitNotesInput: document.querySelector("#visitNotesInput"),
  cancelVisitBtn: document.querySelector("#cancelVisitBtn"),
  detailDialog: document.querySelector("#detailDialog"),
  detailForm: document.querySelector("#detailForm"),
  detailNameInput: document.querySelector("#detailNameInput"),
  detailHouseInput: document.querySelector("#detailHouseInput"),
  detailStreetInput: document.querySelector("#detailStreetInput"),
  detailNotesInput: document.querySelector("#detailNotesInput"),
  detailMeta: document.querySelector("#detailMeta"),
  cancelDetailBtn: document.querySelector("#cancelDetailBtn"),
  deletePersonBtn: document.querySelector("#deletePersonBtn"),
  toast: document.querySelector("#toast")
};

document.addEventListener("DOMContentLoaded", init);

async function init() {
  if (!("indexedDB" in window)) {
    showBlockingMessage("IndexedDB no está disponible en este navegador.");
    return;
  }

  db = await openDb();
  bindEvents();
  await refreshData();
  await renderAll();

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }
}

function bindEvents() {
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });

  el.goNewBtn.addEventListener("click", () => switchTab("new"));
  el.refreshNearbyBtn.addEventListener("click", loadNearbyPeople);
  el.captureGpsBtn.addEventListener("click", captureLocation);
  el.personForm.addEventListener("submit", createPerson);
  el.searchInput.addEventListener("input", renderPeople);
  el.exportBtn.addEventListener("click", exportBackup);
  el.importInput.addEventListener("change", importBackup);
  el.visitForm.addEventListener("submit", saveQuickVisit);
  el.cancelVisitBtn.addEventListener("click", () => el.visitDialog.close());
  el.detailForm.addEventListener("submit", savePersonDetail);
  el.cancelDetailBtn.addEventListener("click", () => el.detailDialog.close());
  el.deletePersonBtn.addEventListener("click", deleteSelectedPerson);
}

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const nextDb = request.result;
      nextDb.createObjectStore("people", { keyPath: "id" });
      const visits = nextDb.createObjectStore("visits", { keyPath: "id" });
      visits.createIndex("personId", "personId", { unique: false });
      visits.createIndex("visitedAt", "visitedAt", { unique: false });
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function tx(storeNames, mode = "readonly") {
  const transaction = db.transaction(storeNames, mode);
  const stores = Array.isArray(storeNames)
    ? storeNames.map((name) => transaction.objectStore(name))
    : transaction.objectStore(storeNames);
  return { transaction, stores };
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
}

async function getAll(storeName) {
  const { stores } = tx(storeName);
  return requestToPromise(stores.getAll());
}

async function refreshData() {
  peopleCache = await getAll("people");
  visitsCache = await getAll("visits");
  peopleCache.sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
}

async function renderAll() {
  renderStats();
  renderPeople();
}

function switchTab(tabName) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
  document.querySelector(`#tab-${tabName}`).classList.add("active");
  document.querySelectorAll(".tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.tab === tabName);
  });

  if (tabName === "stats") renderStats();
  if (tabName === "people") renderPeople();
}

function captureLocation() {
  if (!navigator.geolocation) {
    el.gpsStatus.textContent = "GPS no disponible en este navegador.";
    return;
  }

  el.gpsStatus.textContent = "Buscando ubicación...";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const { latitude, longitude, accuracy } = position.coords;
      if (accuracy > REQUIRED_ACCURACY_M) {
        capturedLocation = null;
        el.gpsStatus.textContent = `Precisión actual: ${formatDistance(accuracy)}. Reintenta hasta llegar a 25 m o menos.`;
        return;
      }

      capturedLocation = { latitude, longitude, gpsAccuracy: accuracy };
      el.gpsStatus.textContent = `Ubicación lista. Precisión: ${formatDistance(accuracy)}.`;
    },
    (error) => {
      capturedLocation = null;
      el.gpsStatus.textContent = geolocationErrorMessage(error);
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
  );
}

async function createPerson(event) {
  event.preventDefault();

  const name = el.nameInput.value.trim();
  if (!name) {
    toast("El nombre es obligatorio.");
    return;
  }

  if (!capturedLocation) {
    toast("Captura una ubicación con precisión de 25 m o menos.");
    return;
  }

  const now = new Date().toISOString();
  const person = {
    id: crypto.randomUUID(),
    name,
    house: el.houseInput.value.trim(),
    street: el.streetInput.value.trim(),
    latitude: capturedLocation.latitude,
    longitude: capturedLocation.longitude,
    gpsAccuracy: capturedLocation.gpsAccuracy,
    notes: el.notesInput.value.trim(),
    createdAt: now,
    updatedAt: now,
    lastVisitAt: now
  };
  const visit = { id: crypto.randomUUID(), personId: person.id, visitedAt: now };

  const { transaction, stores } = tx(["people", "visits"], "readwrite");
  stores[0].put(person);
  stores[1].put(visit);
  await transactionDone(transaction);

  el.personForm.reset();
  capturedLocation = null;
  el.gpsStatus.textContent = "Sin ubicación capturada.";
  await refreshData();
  renderAll();
  toast("Persona guardada con primera visita.");
  switchTab("home");
}

function loadNearbyPeople() {
  if (!navigator.geolocation) {
    el.locationStatus.textContent = "GPS no disponible en este navegador.";
    return;
  }

  el.locationStatus.textContent = "Solicitando ubicación actual...";
  navigator.geolocation.getCurrentPosition(
    (position) => {
      const nearby = peopleCache
        .map((person) => ({
          person,
          distance: distanceMeters(
            position.coords.latitude,
            position.coords.longitude,
            person.latitude,
            person.longitude
          )
        }))
        .filter((item) => item.distance <= NEARBY_RADIUS_M)
        .sort((a, b) => a.distance - b.distance);

      el.locationStatus.textContent = `${nearby.length} persona(s) dentro de 500 m.`;
      renderNearby(nearby);
    },
    (error) => {
      el.locationStatus.textContent = geolocationErrorMessage(error);
      el.nearbyList.innerHTML = "";
    },
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
  );
}

function renderNearby(items) {
  if (!items.length) {
    el.nearbyList.innerHTML = `<div class="status-card">Sin personas cercanas dentro de 500 m.</div>`;
    return;
  }

  el.nearbyList.innerHTML = items
    .map(({ person, distance }) => personCard(person, { distance }))
    .join("");
  attachCardHandlers(el.nearbyList);
}

function renderPeople() {
  const query = el.searchInput.value.trim().toLowerCase();
  const filtered = peopleCache.filter((person) => {
    const text = `${person.name} ${person.street}`.toLowerCase();
    return text.includes(query);
  });

  if (!filtered.length) {
    el.peopleList.innerHTML = `<div class="status-card">No hay personas para mostrar.</div>`;
    return;
  }

  el.peopleList.innerHTML = filtered.map((person) => personCard(person, { detail: true })).join("");
  attachCardHandlers(el.peopleList);
}

function renderStats() {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const monthVisits = visitsCache.filter((visit) => new Date(visit.visitedAt) >= start);
  const visitedPeople = new Set(monthVisits.map((visit) => visit.personId));
  const newPeople = peopleCache.filter((person) => new Date(person.createdAt) >= start);
  const activeDays = new Set(monthVisits.map((visit) => visit.visitedAt.slice(0, 10))).size;
  const average = activeDays ? (monthVisits.length / activeDays).toFixed(1) : "0";

  el.statsGrid.innerHTML = [
    statCard("Visitas", monthVisits.length),
    statCard("Personas visitadas", visitedPeople.size),
    statCard("Personas nuevas", newPeople.length),
    statCard("Promedio por día activo", average)
  ].join("");

  const cutoff = Date.now() - 30 * DAY_MS;
  const overdue = peopleCache
    .filter((person) => !person.lastVisitAt || new Date(person.lastVisitAt).getTime() <= cutoff)
    .sort((a, b) => new Date(a.lastVisitAt || 0) - new Date(b.lastVisitAt || 0));

  el.overdueList.innerHTML = overdue.length
    ? overdue.map((person) => personCard(person)).join("")
    : `<div class="status-card">${peopleCache.length ? "No hay personas atrasadas." : "Sin datos para estadísticas."}</div>`;
  attachCardHandlers(el.overdueList);
}

function personCard(person, options = {}) {
  const address = [person.house, person.street].filter(Boolean).join(", ") || "Sin dirección";
  const distance = Number.isFinite(options.distance) ? `<span>${formatDistance(options.distance)}</span>` : "";
  const mapsButton = hasValidCoordinates(person)
    ? `<a class="secondary-button map-button" href="${googleMapsUrl(person)}" target="_blank" rel="noopener noreferrer">Ver en Maps</a>`
    : "";
  const detailButton = options.detail
    ? `<button class="secondary-button" type="button" data-detail="${person.id}">Editar</button>`
    : "";

  return `
    <article class="person-card">
      <div class="card-head">
        <div>
          <div class="person-name">${escapeHtml(person.name)}</div>
          <div class="meta-line">${escapeHtml(address)}</div>
        </div>
        ${distance}
      </div>
      <div class="meta-line">Última visita: ${formatDate(person.lastVisitAt)}</div>
      ${person.notes ? `<div>${escapeHtml(person.notes)}</div>` : ""}
      <div class="row-actions">
        <button class="primary-button" type="button" data-visit="${person.id}">Registrar revisita</button>
        ${mapsButton}
        ${detailButton}
      </div>
    </article>
  `;
}

function statCard(label, value) {
  return `
    <article class="stat-card">
      <div class="stat-value">${value}</div>
      <div class="meta-line">${label}</div>
    </article>
  `;
}

function attachCardHandlers(container) {
  container.querySelectorAll("[data-visit]").forEach((button) => {
    button.addEventListener("click", () => openVisitDialog(button.dataset.visit));
  });
  container.querySelectorAll("[data-detail]").forEach((button) => {
    button.addEventListener("click", () => openDetailDialog(button.dataset.detail));
  });
}

function openVisitDialog(personId) {
  selectedVisitPerson = peopleCache.find((person) => person.id === personId);
  if (!selectedVisitPerson) return;

  el.visitTitle.textContent = `Revisita: ${selectedVisitPerson.name}`;
  el.visitNotesInput.value = selectedVisitPerson.notes || "";
  el.visitDialog.showModal();
}

async function saveQuickVisit(event) {
  event.preventDefault();
  if (!selectedVisitPerson) return;

  const now = new Date().toISOString();
  const person = {
    ...selectedVisitPerson,
    notes: el.visitNotesInput.value.trim(),
    updatedAt: now,
    lastVisitAt: now
  };
  const visit = { id: crypto.randomUUID(), personId: person.id, visitedAt: now };

  const { transaction, stores } = tx(["people", "visits"], "readwrite");
  stores[0].put(person);
  stores[1].put(visit);
  await transactionDone(transaction);

  el.visitDialog.close();
  selectedVisitPerson = null;
  await refreshData();
  renderAll();
  loadNearbyPeople();
  toast("Revisita registrada.");
}

function openDetailDialog(personId) {
  selectedDetailPerson = peopleCache.find((person) => person.id === personId);
  if (!selectedDetailPerson) return;

  el.detailNameInput.value = selectedDetailPerson.name || "";
  el.detailHouseInput.value = selectedDetailPerson.house || "";
  el.detailStreetInput.value = selectedDetailPerson.street || "";
  el.detailNotesInput.value = selectedDetailPerson.notes || "";
  el.detailMeta.textContent = `Creada: ${formatDate(selectedDetailPerson.createdAt)} · GPS: ${formatDistance(selectedDetailPerson.gpsAccuracy || 0)}`;
  el.detailDialog.showModal();
}

async function savePersonDetail(event) {
  event.preventDefault();
  if (!selectedDetailPerson) return;

  const name = el.detailNameInput.value.trim();
  if (!name) {
    toast("El nombre es obligatorio.");
    return;
  }

  const person = {
    ...selectedDetailPerson,
    name,
    house: el.detailHouseInput.value.trim(),
    street: el.detailStreetInput.value.trim(),
    notes: el.detailNotesInput.value.trim(),
    updatedAt: new Date().toISOString()
  };

  const { transaction, stores } = tx("people", "readwrite");
  stores.put(person);
  await transactionDone(transaction);

  el.detailDialog.close();
  selectedDetailPerson = null;
  await refreshData();
  renderAll();
  toast("Persona actualizada.");
}

async function deleteSelectedPerson() {
  if (!selectedDetailPerson) return;

  const confirmation = prompt(`Escribe BORRAR para eliminar a ${selectedDetailPerson.name} y todas sus visitas.`);
  if (confirmation !== "BORRAR") return;

  const { transaction, stores } = tx(["people", "visits"], "readwrite");
  stores[0].delete(selectedDetailPerson.id);
  visitsCache
    .filter((visit) => visit.personId === selectedDetailPerson.id)
    .forEach((visit) => stores[1].delete(visit.id));
  await transactionDone(transaction);

  el.detailDialog.close();
  selectedDetailPerson = null;
  await refreshData();
  renderAll();
  toast("Persona borrada.");
}

function exportBackup() {
  const payload = {
    exportedAt: new Date().toISOString(),
    people: peopleCache,
    visits: visitsCache
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `revisitas-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;

  try {
    const payload = JSON.parse(await file.text());
    if (!Array.isArray(payload.people) || !Array.isArray(payload.visits)) {
      throw new Error("Estructura inválida.");
    }

    const existingPeople = new Map(peopleCache.map((person) => [person.id, person]));
    const { transaction, stores } = tx(["people", "visits"], "readwrite");

    payload.people.forEach((person) => {
      if (!isValidPerson(person)) throw new Error("Persona inválida.");
      const existing = existingPeople.get(person.id);
      if (!existing || new Date(person.updatedAt || 0) >= new Date(existing.updatedAt || 0)) {
        stores[0].put(person);
      }
    });

    payload.visits.forEach((visit) => {
      if (!isValidVisit(visit)) throw new Error("Visita inválida.");
      stores[1].put(visit);
    });

    await transactionDone(transaction);
    await refreshData();
    renderAll();
    toast("Respaldo importado.");
  } catch (error) {
    toast(error.message || "No se pudo importar el respaldo.");
  }
}

function isValidPerson(person) {
  return person && typeof person.id === "string" && typeof person.name === "string";
}

function isValidVisit(visit) {
  return visit && typeof visit.id === "string" && typeof visit.personId === "string" && typeof visit.visitedAt === "string";
}

function showBlockingMessage(message) {
  document.querySelector("main").innerHTML = `<div class="status-card">${escapeHtml(message)}</div>`;
}

function geolocationErrorMessage(error) {
  if (error.code === error.PERMISSION_DENIED) return "GPS denegado. Activa permisos de ubicación para esta app.";
  if (error.code === error.TIMEOUT) return "GPS tardó demasiado. Reintenta en un lugar con mejor señal.";
  return "No se pudo obtener la ubicación actual.";
}

function distanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (value) => (value * Math.PI) / 180;
  const earthRadius = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function hasValidCoordinates(person) {
  return Number.isFinite(person.latitude) && Number.isFinite(person.longitude);
}

function googleMapsUrl(person) {
  const latitude = encodeURIComponent(person.latitude);
  const longitude = encodeURIComponent(person.longitude);
  return `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`;
}

function formatDistance(meters) {
  if (!Number.isFinite(meters)) return "";
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function formatDate(value) {
  if (!value) return "Sin visitas";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function toast(message) {
  el.toast.textContent = message;
  el.toast.classList.add("show");
  clearTimeout(toast.timeoutId);
  toast.timeoutId = setTimeout(() => el.toast.classList.remove("show"), 3200);
}
