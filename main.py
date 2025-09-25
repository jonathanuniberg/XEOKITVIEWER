from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import numpy as np

# ---- optionale Imports für Mitsuba/Sionna ----
HAVE_SIM = True
try:
    import mitsuba as mi
    import sionna.rt
    from sionna.rt import (
        Scene, load_scene, Transmitter, Receiver, PlanarArray,
        PathSolver, RadioMapSolver, load_mesh, watt_to_dbm, transform_mesh,
        cpx_abs_square
    )
except Exception as _e:
    HAVE_SIM = False
    mi = None
    sionna = None
    Scene = load_scene = Transmitter = Receiver = PlanarArray = PathSolver = \
        RadioMapSolver = load_mesh = watt_to_dbm = transform_mesh = cpx_abs_square = None



no_preview = True 

scene: Scene = None

class RadioMapRequest(BaseModel):
    model_url: str = "./mitsuba_scene_generated.xml"
    frequency: float
    tx_position: list[float]
    tx_orientation: list[float] = [0.0, 0.0, 0.0]
    tx_power: float
    antenna_pattern: str = "iso"

class SceneRequest(BaseModel):
    model_url: str

class AntennaRequest(BaseModel):
    name: str
    frequency: float
    tx_position: list[float]
    tx_orientation: list[float] = [0.0, 0.0, 0.0]
    tx_power: float
    antenna_pattern: str = "iso"

def load_mitsuba_scene(SceneRequest):
    scene.load(SceneRequest.model_url)

def set_receivers(req: AntennaRequest):
    scene.frequency = req.frequency
    scene.rx_array = PlanarArray(num_rows=1,
                                num_cols=1,
                                pattern="iso",
                                polarization="V")
    rx = Transmitter(name=req.name,
                    position=req.tx_position,
                    orientation=req.tx_orientation,
                    power_dbm=req.tx_power)
    scene.add(rx)
    
def set_transmitter(req: AntennaRequest):
    scene.frequency = req.frequency
    scene.tx_array = PlanarArray(num_rows=1,
                                num_cols=1,
                                pattern="iso",
                                polarization="V")
    tx = Transmitter(name=req.name,
                    position=req.tx_position,
                    orientation=req.tx_orientation,
                    power_dbm=req.tx_power)
    scene.add(tx)
    
def compute_radio_map_mean(req: RadioMapRequest):
    if not HAVE_SIM:
        raise HTTPException(
            status_code=501,
            detail="Mitsuba/Sionna sind in diesem Container nicht installiert."
        )

    if load_scene is None:
        raise HTTPException(status_code=500, detail="load_scene nicht verfügbar.")

    print("DEBUG loading scene from:", req.model_url)
    scene = load_scene(req.model_url)

    if scene is None:
        raise HTTPException(status_code=400, detail="Scene konnte nicht geladen werden.")

    scene.tx_array = PlanarArray(num_rows=1, num_cols=1,
                                 pattern=req.antenna_pattern, polarization="V")
    scene.rx_array = scene.tx_array

    tx0 = Transmitter(name='tx0',
                      position=req.tx_position,
                      orientation=req.tx_orientation,
                      power_dbm=req.tx_power)
    scene.add(tx0)

    scene.frequency = req.frequency

    rm_solver = RadioMapSolver()
    rm = rm_solver(scene,
                   max_depth=5,
                   samples_per_tx=10**7,
                   cell_size=(5, 5),
                   center=[0, 0, 0],
                   size=[400, 400],
                   orientation=[0, 0, 0])

    vals = rm.rss.numpy()
    mask = vals > 0
    valid_vals = vals[mask]
    mean_linear = np.mean(valid_vals)
    mean_db = 10 * np.log10(mean_linear)
    return mean_db


from fastapi.middleware.cors import CORSMiddleware

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type"],
)




@app.get("/")
async def root():
    return {"message": "Hello World"}

@app.get("/coverage/")
async def get_coverage():
    if not HAVE_SIM:
        raise HTTPException(status_code=501, detail="Simulation nicht verfügbar (keine Mitsuba/Sionna-Installation).")
    scene = load_scene("./mitsuba_scene_generated.xml")
    rm_solver = RadioMapSolver()
    rm = rm_solver(scene,
                max_depth=5,           # Maximum number of ray scene interactions
                samples_per_tx=10**7 , # If you increase: less noise, but more memory required
                cell_size=(5, 5),      # Resolution of the radio map
                center=[0, 0, 0],      # Center of the radio map
                size=[400, 400],       # Total size of the radio map
                orientation=[0, 0, 0]) # Orientation of the radio map, e.g., could be also vertical
    vals = rm.rss.numpy()
    mask = vals > 0
    valid_vals = vals[mask]

    mean_linear = np.mean(valid_vals)
    mean_db = 10 * np.log10(mean_linear)

    return {"message": f"{mean_db}"}

@app.post("/coverage/")
async def radio_map_mean(req: RadioMapRequest):
    try:
        print(req)
        mean_val = compute_radio_map_mean(req)
        return {"mean_rss_db": mean_val}
    except Exception as e:
        import traceback
        traceback.print_exc()
        return {"error": str(e)}

