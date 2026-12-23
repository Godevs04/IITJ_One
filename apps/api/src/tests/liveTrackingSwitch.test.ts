import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import { config } from '../config';
import transportLiveRouter from '../routes/public/transportLive';
import rideRouter from '../routes/public/ride';

describe('live bus tracking switched off', () => {
  const original = config.liveTrackingEnabled;
  let baseUrl = '';
  let close: () => Promise<void> = async () => undefined;

  before(async () => {
    (config as { liveTrackingEnabled: boolean }).liveTrackingEnabled = false;
    const app = express();
    app.use(express.json());
    app.use('/transport/live', transportLiveRouter);
    app.use('/ride', rideRouter);
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  });

  after(async () => {
    (config as { liveTrackingEnabled: boolean }).liveTrackingEnabled = original;
    await close();
  });

  it('is off unless LIVE_TRACKING_ENABLED=true', () => {
    assert.equal(original, process.env.LIVE_TRACKING_ENABLED === 'true');
  });

  it('GET /transport/live keeps its shape and returns no trips', async () => {
    const res = await fetch(`${baseUrl}/transport/live?campus=iitj`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { campusId: 'iitj', trips: [] });
  });

  it('POST /ride/start is refused', async () => {
    const res = await fetch(`${baseUrl}/ride/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ campusId: 'iitj', direction: 'departure', latitude: 26.47, longitude: 73.11 }),
    });
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { error: 'live_tracking_disabled' });
  });
});
