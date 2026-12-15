import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/bachs/status', (_req, res) => {
    res.json({
      hostedCheckoutAvailable: Boolean(process.env.BACHS_SECRET_KEY?.trim()),
    });
  });

  app.post('/api/bachs/checkout', async (req, res) => {
    const secretKey = process.env.BACHS_SECRET_KEY?.trim();
    if (!secretKey) {
      res.status(200).json({
        configured: false,
        message:
          'Server BACHS_SECRET_KEY is not configured. Use Nomso’s Bachs Payment Link or direct NGN Virtual Account transfer.',
      });
      return;
    }

    const { amount, currency, reference, supporterName, dishSummary } = req.body ?? {};
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      res.status(400).json({ error: 'Invalid meal amount.' });
      return;
    }

    const validCurrency = currency === 'USD' ? 'USD' : 'NGN';
    const appUrl = (process.env.APP_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

    try {
      const response = await fetch('https://api.bachs.io/v1/checkout/sessions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${secretKey}`,
        },
        body: JSON.stringify({
          amount: Math.round(parsedAmount * 100),
          currency: validCurrency,
          reference: String(reference || `NOMSO-${Date.now()}`).slice(0, 64),
          description: `${String(dishSummary || 'Meal treat for Nomso').slice(0, 120)} — from ${String(supporterName || 'A Friend').slice(0, 50)}`,
          success_url: `${appUrl}/?treat_ref=${encodeURIComponent(String(reference || ''))}`,
          cancel_url: appUrl,
        }),
      });

      const payload = (await response.json()) as {
        url?: string;
        data?: { checkout_url?: string; url?: string };
        message?: string;
      };

      const checkoutUrl =
        payload.url || payload.data?.checkout_url || payload.data?.url;

      if (!response.ok || !checkoutUrl) {
        res.status(502).json({
          configured: true,
          error: payload.message || 'Unable to create Bachs checkout session.',
        });
        return;
      }

      res.json({ configured: true, checkoutUrl });
    } catch (error) {
      console.error('Bachs checkout request failed:', error);
      res.status(502).json({
        configured: true,
        error: 'Network error reaching Bachs checkout API.',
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
