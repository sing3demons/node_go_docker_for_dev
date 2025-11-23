import express, { type Express } from 'express';
import morgan from 'morgan';
import { setupRouter } from './router.js';
import type { MongoClient } from 'mongodb';
import type { Server } from 'http';

class AppServer {
    private app: Express;
    private port: number;

    constructor(port: number = 3000) {
        const app: Express = express();
        this.app = app;
        this.port = port;
    }

    public async initialize(db: MongoClient): Promise<void> {
        this.app.use(express.json());
        this.app.use(express.urlencoded({ extended: true }));
        this.app.use(morgan('dev'));
        // healthz
        this.app.get('/healthz', (req, res) => {
            res.status(200).send('OK');
        });

        this.app.use('/api/v1/auth', await setupRouter(db));
    }

    public start(): void {
        const server = this.app.listen(this.port, () => {
            console.log(`Server is running on port ${this.port}`);
        });

        // handle Ctrl+C
        process.on('SIGINT', () => this.shutdown(server, 'SIGINT'));

        // handle docker stop / kubernetes
        process.on('SIGTERM', () => this.shutdown(server, 'SIGTERM'));
    }

    // --- Graceful Shutdown ---
    private shutdown(server: Server, signal: string) {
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
    }
}

export default AppServer;