import mongodb, { type MongoClient } from 'mongodb';
import config from './config.js';


async function connectToDatabase(): Promise<MongoClient> {
    const mongoUrl = config.get<string>('mongoUri');
    if (!mongoUrl) {
        throw new Error('MONGO_URL is not defined in environment variables');
    }
    const client = new mongodb.MongoClient(mongoUrl);

    try {
        await client.connect();
        console.log('Connected to MongoDB');
        return client
    } catch (error) {
        console.error('Failed to connect to MongoDB:', error);
        throw error;
    }
}

export { connectToDatabase };