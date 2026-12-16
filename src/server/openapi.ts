export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'VARKYRO Email Infrastructure API',
      version: '1.4.0',
      description:
        'Versioned REST API for transactional email sending, batch submissions, real DNS domain verification, OTP passcodes, webhooks, events, and usage metering.',
      contact: {
        name: 'VARKYRO',
        url: 'https://varkyro.com',
      },
      license: {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT',
      },
    },
    servers: [{ url: baseUrl.replace(/\/$/, '') }],
    components: {
      securitySchemes: {
        ApiKeyAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Scoped workspace API key (vrk_test_... or vrk_live_...).',
        },
      },
    },
    security: [{ ApiKeyAuth: [] }],
    paths: {
      '/v1/emails': {
        post: {
          summary: 'Send a single email',
          parameters: [
            {
              name: 'Idempotency-Key',
              in: 'header',
              required: false,
              schema: { type: 'string' },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['from', 'to'],
                  properties: {
                    from: { type: 'string', example: 'VARKYRO <noreply@yourdomain.com>' },
                    to: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }] },
                    cc: { type: 'array', items: { type: 'string' } },
                    bcc: { type: 'array', items: { type: 'string' } },
                    replyTo: { type: 'string' },
                    subject: { type: 'string' },
                    html: { type: 'string' },
                    text: { type: 'string' },
                    templateId: { type: 'string', format: 'uuid' },
                    variables: { type: 'object' },
                    scheduledFor: { type: 'string', format: 'date-time' },
                    idempotencyKey: { type: 'string' },
                  },
                },
              },
            },
          },
          responses: {
            '202': { description: 'Message accepted and queued for worker dispatch.' },
            '400': { description: 'Validation error.' },
            '403': { description: 'Unverified domain (live) or missing API key scope.' },
            '429': { description: 'Rate limit or monthly quota exceeded.' },
          },
        },
        get: {
          summary: 'List workspace messages',
          responses: { '200': { description: 'Paginated message list.' } },
        },
      },
      '/v1/emails/batch': {
        post: {
          summary: 'Submit up to 50 emails in a single batch with per-item outcomes',
          responses: { '200': { description: 'Per-item acceptance and rejection results.' } },
        },
      },
      '/v1/emails/{id}': {
        get: {
          summary: 'Retrieve message status, recipients, and event timeline',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Message detail.' }, '404': { description: 'Not found.' } },
        },
      },
      '/v1/emails/{id}/cancel': {
        post: {
          summary: 'Cancel a queued or scheduled email before dispatch',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Cancelled.' } },
        },
      },
      '/v1/domains': {
        post: {
          summary: 'Register a domain and generate unique DNS verification records',
          responses: { '201': { description: 'Domain created with DNS records.' } },
        },
      },
      '/v1/domains/{id}/dns': {
        get: {
          summary: 'Get required DNS records and historical verification checks',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'DNS records and checks.' } },
        },
      },
      '/v1/domains/{id}/verify': {
        post: {
          summary: 'Execute real public DNS lookups for ownership, DKIM, SPF, DMARC, and MX',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Fresh DNS verification results.' } },
        },
      },
      '/v1/api-keys': {
        post: {
          summary: 'Create a scoped API key (secret revealed once)',
          responses: { '201': { description: 'API key created.' } },
        },
      },
      '/v1/webhooks': {
        post: {
          summary: 'Create an HMAC-signed webhook endpoint',
          responses: { '201': { description: 'Webhook endpoint created.' } },
        },
      },
      '/v1/otp/send': {
        post: {
          summary: 'Generate and send a hashed transactional 6-digit OTP email',
          responses: { '202': { description: 'OTP created and queued.' } },
        },
      },
      '/v1/otp/verify': {
        post: {
          summary: 'Verify a one-time passcode with attempt limiting',
          responses: { '200': { description: 'Verification outcome.' } },
        },
      },
      '/v1/verify-email': {
        post: {
          summary: 'Non-invasive email syntax, disposable domain, and MX check',
          responses: { '200': { description: 'Risk check result.' } },
        },
      },
      '/v1/usage': {
        get: {
          summary: 'Read current billing-period usage ledger and quota',
          responses: { '200': { description: 'Usage metrics.' } },
        },
      },
      '/v1/events': {
        get: {
          summary: 'Read chronological delivery and webhook events',
          responses: { '200': { description: 'Event list.' } },
        },
      },
      '/v1/inbound/receive': {
        post: {
          summary: 'Receive HMAC-signed inbound parsed email payload from receiving MTA',
          security: [],
          responses: { '202': { description: 'Inbound message persisted.' }, '401': { description: 'Invalid signature.' } },
        },
      },
      '/v1/webhooks/provider/resend': {
        post: {
          summary: 'Ingest Svix-signed Resend delivery lifecycle webhooks',
          security: [],
          responses: { '200': { description: 'Webhook processed.' }, '401': { description: 'Invalid or stale signature.' } },
        },
      },
      '/v1/webhooks/payment/razorpay': {
        post: {
          summary: 'Ingest HMAC-SHA256 signed Razorpay payment webhooks (payment.captured, payment.failed)',
          security: [],
          responses: { '200': { description: 'Webhook reconciled.' }, '401': { description: 'Invalid signature.' } },
        },
      },
    },
  };
}
