import AppServer from "./server.js";
import { connectToDatabase } from "./db.js";
import config from "./config.js";

const PORT = process.env.PORT || 3000;

async function startServer() {

    const appServer = new AppServer(config.get('port'));
    const db = await connectToDatabase();
    await appServer.initialize(db);
    // --- Start server ---
    appServer.start();

}

startServer().catch((error: Error) => {
    console.error("Failed to start server:", error);
    process.exit(1);
});
