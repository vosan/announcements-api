import "dotenv/config";
import { createApp } from "./src/app.ts";
import logger from "./src/logger.ts";

const port = Number(process.env.PORT || 3000);

createApp().listen(port, () => {
  logger.info({ port }, "Announcements API listening");
});
