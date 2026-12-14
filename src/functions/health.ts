import { app } from '@azure/functions';

// Liveness only. No credentials or database calls are required.
app.http('loanHealth', {
  methods: ['GET'],
  route: 'health',
  authLevel: 'anonymous',
  handler: async () => ({
    status: 200,
    jsonBody: { service: 'campus-loan-service', status: 'ok' },
  }),
});
