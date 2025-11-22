import express, { type Express } from 'express';
import morgan from 'morgan';

const app: Express = express();

app.use(express.json());
app.use(morgan('dev'));

app.get('/', (req, res) => {
    res.send('Hello, World!');
});

app.get('/healthz', (req, res) => {
    res.status(200).send('OK');
});

export default app;