import type { Server } from "http";
import app from "./server.js";

const PORT = process.env.PORT || 3000;

async function startServer() {
    // --- Start server ---
    const server = app.listen(PORT, () => {
        console.log(`Server started on port ${PORT}`);
    });


    // handle Ctrl+C
    process.on('SIGINT', () => shutdown(server, 'SIGINT'));

    // handle docker stop / kubernetes
    process.on('SIGTERM', () => shutdown(server, 'SIGTERM'));
}

// --- Graceful Shutdown ---
const shutdown = (server: Server, signal: string) => {
    console.log(`\nReceived ${signal}. Shutting down gracefully...`);

    // ปิดไม่ให้รับ request ใหม่
    server.close(err => {
        if (err) {
            console.error('Error closing server:', err);
            process.exit(1);
        }

        console.log('HTTP server closed.');
        process.exit(0);
    });

    // Timeout กันเซิฟเวอร์ค้าง
    setTimeout(() => {
        console.warn('Force shutdown due to timeout.');
        process.exit(1);
    }, 10_000).unref(); // 10 วินาที
};

startServer().catch(err => {
    console.error('Failed to start server:', err);
    process.exit(1);
});