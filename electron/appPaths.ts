import { mkdirSync } from "node:fs";
import path from "node:path";
import { app } from "electron";

export const IS_MEMOJI_PROTOTYPE = import.meta.env.VITE_MEMOJI_PROTOTYPE === "1";
if (process.env["VITE_DEV_SERVER_URL"] || IS_MEMOJI_PROTOTYPE) {
	const dataDirectory = IS_MEMOJI_PROTOTYPE ? "Recordly-memoji-1.4-prototype" : "Recordly-dev";
	const isolatedUserDataPath = path.join(app.getPath("appData"), dataDirectory);
	mkdirSync(path.join(isolatedUserDataPath, "session"), { recursive: true });
	app.setPath("userData", isolatedUserDataPath);
	app.setPath("sessionData", path.join(isolatedUserDataPath, "session"));
}

export const USER_DATA_PATH = app.getPath("userData");
export const RECORDINGS_DIR = path.join(USER_DATA_PATH, "recordings");
