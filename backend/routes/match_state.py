from shared import db
from routes.shelter_run import ShelterRun

shelter_run = ShelterRun(db.nightfall_checkpoints, db.game_results)
