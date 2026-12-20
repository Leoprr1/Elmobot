/**
 @author leo
 */
const fs = require("node:fs");
const path = require("node:path");

const DB_DIR = path.resolve(__dirname, "../database");
const DB_FILE = path.join(DB_DIR, "privateMode.json");

function loadPrivateMode() {
  try {
    if (!fs.existsSync(DB_FILE)) {
      return false; // por defecto SOLO grupos
    }
    const data = JSON.parse(fs.readFileSync(DB_FILE, "utf8"));
    return Boolean(data.privateCommands);
  } catch (error) {
    console.error("[PRIVATEMODE LOAD ERROR]", error);
    return false;
  }
}

function savePrivateMode(state) {
  try {
    if (!fs.existsSync(DB_DIR)) {
      fs.mkdirSync(DB_DIR, { recursive: true });
    }
    fs.writeFileSync(
      DB_FILE,
      JSON.stringify({ privateCommands: Boolean(state) }, null, 2),
      "utf8"
    );
  } catch (error) {
    console.error("[PRIVATEMODE SAVE ERROR]", error);
  }
}

let privateCommands = loadPrivateMode();

function setPrivateMode(state) {
  privateCommands = Boolean(state);
  savePrivateMode(privateCommands);
}

function isPrivateModeEnabled() {
  return privateCommands;
}

module.exports = {
  setPrivateMode,
  isPrivateModeEnabled,
};