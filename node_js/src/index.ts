import express from 'express';
import morgan from 'morgan';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(morgan('dev'));

app.get('/', (req, res) => {
    res.send('Hello, World!');
});

app.get('/healthz', (req, res) => {
    res.status(200).send('OK');
});

// --- Start server ---
const server = app.listen(PORT, () => {
    console.log(`Server started on port ${PORT}`);
});

// --- Graceful Shutdown ---
const shutdown = (signal: string) => {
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

// handle Ctrl+C
process.on('SIGINT', () => shutdown('SIGINT'));

// handle docker stop / kubernetes
process.on('SIGTERM', () => shutdown('SIGTERM'));
