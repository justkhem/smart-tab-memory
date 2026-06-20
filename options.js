import { getOptions, setOptions } from "./lib/storage.js";

const elements = {
  restoreMode: document.querySelector("#restore-mode"),
  saveButton: document.querySelector("#save-options"),
  status: document.querySelector("#status")
};

document.addEventListener("DOMContentLoaded", loadOptions);
elements.saveButton.addEventListener("click", saveOptions);

async function loadOptions() {
  try {
    const options = await getOptions();
    elements.restoreMode.value = options.restoreMode;
  } catch (error) {
    setStatus(error.message || "Options could not be loaded.", "error");
  }
}

async function saveOptions() {
  elements.saveButton.disabled = true;
  setStatus("Saving...");

  try {
    await setOptions({
      restoreMode: elements.restoreMode.value
    });
    setStatus("Options saved.", "success");
  } catch (error) {
    setStatus(error.message || "Options could not be saved.", "error");
  } finally {
    elements.saveButton.disabled = false;
  }
}

function setStatus(message, type = "") {
  elements.status.textContent = message;
  elements.status.className = type ? `status ${type}` : "status";
}
