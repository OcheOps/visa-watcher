(function () {
  const pageText = document.body.innerText;
  const unavailableStrings = [
    "No appointments available",
    "currently no appointments",
    "not available at this time",
    "Aucun rendez-vous n’est actuellement disponible",
    "Es sind momentan keine Termine verfügbar",
    "No hay citas disponibles"
  ];

  const foundAvailable = !unavailableStrings.some(txt => pageText.includes(txt));

  chrome.runtime.sendMessage({
    type: "SLOT_STATUS",
    available: foundAvailable,
    url: window.location.hostname
  });
})();
