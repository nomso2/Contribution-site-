import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

import fs from 'fs';

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseApiKey = fs.existsSync(firebaseConfigPath)
  ? (JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as { apiKey?: string }).apiKey || ''
  : '';
const ADMIN_EMAIL = 'obunmachinomso2@gmail.com';

async function verifyAdminToken(authHeader: string | undefined): Promise<boolean> {
  if (!authHeader?.startsWith('Bearer ') || !firebaseApiKey) return false;
  const idToken = authHeader.slice(7).trim();
  if (!idToken) return false;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      users?: { email?: string; emailVerified?: boolean }[];
    };
    const user = data.users?.[0];
    return Boolean(user?.emailVerified && user.email === ADMIN_EMAIL);
  } catch {
    return false;
  }
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/bachs/status', (_req, res) => {
    const key = process.env.BACHS_SECRET_KEY?.trim() || '';
    res.json({
      configured: Boolean(key),
      mode: key.startsWith('sk_sandbox_') ? 'sandbox' : 'live',
    });
  });

  app.get('/api/bachs/payments', async (req, res) => {
    const isAdmin = await verifyAdminToken(req.headers.authorization);
    if (!isAdmin) {
      res.status(401).json({ error: 'Admin Google sign-in required.' });
      return;
    }

    const secretKey = process.env.BACHS_SECRET_KEY?.trim();
    if (!secretKey) {
      res.status(200).json({
        configured: false,
        payments: [],
        message: 'Add BACHS_SECRET_KEY in Render or AI Studio Secrets to sync Bachs payments automatically.',
      });
      return;
    }

    const baseUrl = secretKey.startsWith('sk_sandbox_')
      ? 'https://sandbox-api.bachs.io'
      : 'https://api.bachs.io';

    try {
      const response = await fetch(`${baseUrl}/v1/payments?limit=25`, {
        headers: {
          Authorization: `Bearer ${secretKey}`,
          'Content-Type': 'application/json',
        },
      });
      const payload = (await response.json()) as {
        data?: Array<Record<string, unknown>>;
        payments?: Array<Record<string, unknown>>;
        message?: string;
      };

      if (!response.ok) {
        res.status(502).json({
          configured: true,
          error: payload.message || 'Unable to fetch payments from Bachs API.',
        });
        return;
      }

      const rawList = Array.isArray(payload.data)
        ? payload.data
        : Array.isArray(payload.payments)
          ? payload.payments
          : [];

      const payments = rawList.map((item) => {
        const rawAmount = Number(item.amount || 0);
        const amountNgn = rawAmount >= 100000 ? Math.round(rawAmount / 100) : Math.round(rawAmount);
        const customer = (item.customer as Record<string, unknown> | undefined) || {};
        return {
          id: String(item.id || ''),
          reference: String(item.reference || item.id || `BACHS_${Date.now()}`),
          status: String(item.status || 'unknown'),
          currency: String(item.currency || 'NGN').toUpperCase(),
          amountNgn,
          supporterName: String(
            customer.name || customer.email || item.customer_name || item.customer_email || 'Bachs Supporter'
          ).slice(0, 60),
          description: String(item.description || 'Bachs Payment Link').slice(0, 160),
          createdAt: String(item.created_at || item.createdAt || ''),
        };
      });

      res.json({ configured: true, payments });
    } catch (error) {
      console.error('Bachs payments sync failed:', error);
      res.status(502).json({
        configured: true,
        error: 'Network error reaching Bachs API.',
      });
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled =
      process.env.DISABLE_HMR === 'true' ||
      Boolean(process.env.APP_URL) ||
      Boolean(process.env.K_SERVICE);
    const vite = await createViteServer({
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-hmr-client-ws',
              enforce: 'post',
              transform(code: string, id: string) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code
                    .replace(
                      'transport.connect(createHMRHandler(handleMessage));',
                      '// HMR WebSocket disabled'
                    )
                    .replace(
                      'setupForwardConsoleHandler(transport, forwardConsole);',
                      '// Console forwarding disabled'
                    );
                }
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : { server: httpServer },
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

createServer();
