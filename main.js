import {
  XKTLoaderPlugin, Viewer,
  Mesh, ReadableGeometry, buildSphereGeometry
} from "https://cdn.jsdelivr.net/npm/@xeokit/xeokit-sdk/dist/xeokit-sdk.es.min.js";

// Viewer 
const viewer = new Viewer({ canvasId: "myCanvas" });

// Kamera
viewer.camera.eye = [0, 5, 15];
viewer.camera.look = [0, 0, 0];
viewer.camera.up = [0, 1, 0]; // Y-up

// Modell laden
const xktLoader = new XKTLoaderPlugin(viewer);
xktLoader.load({ id: "myModel", src: "./mit.ifc.xkt" });

// --- Koordinaten-Mapping ---
// xeokit [x,y,z] → sionna [x,z,-y]
function toSionnaCoords(pos) {
  const [x, y, z] = pos;
  return [x, -z, y];
}

// --- Antennen-Logik ---
const antennas = [];
let placingAntenna = false;

// Geometrie für Antennen
const sphereGeometry = new ReadableGeometry(viewer.scene, buildSphereGeometry({
  id: "antennaGeom",
  radius: 0.2
}));

// Sidebar-Elemente
const addAntennaBtn = document.getElementById("addAntennaBtn");
const antennaList = document.getElementById("antennaList");
const runSimBtn = document.getElementById("runSimBtn");

// Button: nächste Szene-Klick setzt Antenne
addAntennaBtn.addEventListener("click", () => {
  placingAntenna = true;
  addAntennaBtn.textContent = "Click in Scene";
});

// Szene-Klick → Antenne platzieren
viewer.scene.input.on("mouseclicked", (coords) => {
  if (!placingAntenna) return;

  const hit = viewer.scene.pick({ canvasPos: coords, pickSurface: true });
  if (!hit) return;

  const antennaId = antennas.length;

  const antenna = new Mesh(viewer.scene, {
    id: antennaId,
    geometry: sphereGeometry,
    position: hit.worldPos,     // xeokit liefert [x,y,z]
    colorize: [1, 0, 0]
  });

  antennas.push(antenna);

  // --- UI-Eintrag ---
  const li = document.createElement("li");
  const label = document.createElement("span");

  const setLabel = () => {
    const [x, y, z] = antenna.position;
    
    label.textContent = `Antenna ${antennaId + 1}: X=${x.toFixed(2)} Y=${(y).toFixed(2)} Z=${z.toFixed(2)}`;
  };
  setLabel();
  li.appendChild(label);

  // Löschen
  const delBtn = document.createElement("button");
  delBtn.textContent = "X";
  delBtn.style.marginLeft = "8px";
  delBtn.addEventListener("click", () => {
    antenna.destroy();
    const idx = antennas.indexOf(antenna);
    if (idx > -1) antennas.splice(idx, 1);
    li.remove();
  });
  li.appendChild(delBtn);

  // Eingabefelder (mit Y-Invertierung)
  function addCoordInput(labelText, coordKey) {
    const wrapper = document.createElement("div");
    wrapper.style.marginTop = "4px";

    const lbl = document.createElement("label");
    lbl.textContent = labelText;
    lbl.style.display = "inline-block";
    lbl.style.width = "20px";

    const input = document.createElement("input");
    input.type = "number";
    input.step = "0.1";

    let val;
    if (coordKey === "Z") {
      val = antenna.position[2]; 
    } else if (coordKey === "X") {
      val = antenna.position[0];
    } else if (coordKey === "Y") {
      val = antenna.position[1];
    }

    input.value = val.toFixed(2);
    input.style.width = "60px";

    input.addEventListener("input", () => {
      let v = parseFloat(input.value);
      if (!isNaN(v)) {
        const p = [...antenna.position];
        if (coordKey === "Y") {
          p[1] = v;   
        } else if (coordKey === "X") {
          p[0] = v;
        } else if (coordKey === "Z") {
          p[2] = v;
        }
        antenna.position = p;
        setLabel();
      }
    });

    wrapper.appendChild(lbl);
    wrapper.appendChild(input);
    return wrapper;
  }

  li.appendChild(addCoordInput("X:", "X"));
  li.appendChild(addCoordInput("Y:", "Y")); // invertiert
  li.appendChild(addCoordInput("Z:", "Z"));
  

  antennaList.appendChild(li);

  // Platziermodus beenden
  placingAntenna = false;
  addAntennaBtn.textContent = "➕ Antenne platzieren";
});

// --- Simulation starten ---
runSimBtn.addEventListener("click", async () => {
  const antennaCoords = antennas.map((ant) => ant.position.map(Number));

  if (antennaCoords.length === 0) {
    alert("Bitte mindestens eine Antenne platzieren!");
    return;
  }

  // Mapping für Backend
  const pos = toSionnaCoords(Array.from(antennaCoords[0]));

  const body = {
    model_url: "./mitsuba_scene_generated.xml",
    frequency: 3.5e9,
    tx_position: pos,            // jetzt [x,z,-y]
    tx_orientation: [0, 0, 0],
    tx_power: 20,
    antenna_pattern: "iso"
  };

  console.log("➡️ Sending request:", body);

  const response = await fetch("http://127.0.0.1:8000/coverage/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  const result = await response.json();
  console.log("ALL:", response);
  console.log("Simulation Result:", result);

});
