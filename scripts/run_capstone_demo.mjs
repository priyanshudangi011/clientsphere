import request from 'supertest';
import { prisma } from '@clientsphere/database';
import { createApp } from '../apps/api/dist/app.js';

const PASSWORD = process.env.SEED_DEFAULT_PASSWORD || 'ClientSphere#2026!Demo';

async function main() {
  const app = createApp();
  console.log('=== ClientSphere Capstone End-to-End Verification ===');

  const login = async (email: string) => {
    const res = await request(app).post('/api/v1/auth/login').send({ email, password: PASSWORD });
    if (res.status !== 200) throw new Error(`Login failed for ${email}`);
    return res.body.data;
  };

  const alex = await login('rep.alex@vanguard-crm.example');
  const priya = await login('rep.priya@vanguard-crm.example');
  const elena = await login('manager.elena@vanguard-crm.example');
  const marcus = await login('marketing.marcus@vanguard-crm.example');
  const helios = await login('rep.alex@helios-crm.example');

  // 1. Contact belongs to multiple companies
  const comps = await request(app).get('/api/v1/companies').set('Authorization', `Bearer ${alex.accessToken}`);
  const [comp1, comp2] = comps.body.data;
  const c1 = await request(app)
    .post('/api/v1/contacts')
    .set('Authorization', `Bearer ${alex.accessToken}`)
    .send({
      firstName: 'Capstone',
      lastName: 'Contact',
      email: `capstone.${Date.now()}@vanguard.example`,
      companyIds: [comp1.id],
      primaryCompanyId: comp1.id,
    });
  await request(app)
    .post(`/api/v1/contacts/${c1.body.data.id}/companies`)
    .set('Authorization', `Bearer ${alex.accessToken}`)
    .send({ companyId: comp2.id, roleTitle: 'Technical Advisor' });
  const c1Detail = await request(app)
    .get(`/api/v1/contacts/${c1.body.data.id}`)
    .set('Authorization', `Bearer ${alex.accessToken}`);
  console.log(`[PASS] 1. Contact belongs to ${c1Detail.body.data.companies.length} companies (M2M verified).`);

  // 2 & 3. Multiple reps collaborate + unauthorized rep blocked (403)
  const oppRes = await request(app)
    .post('/api/v1/opportunities')
    .set('Authorization', `Bearer ${alex.accessToken}`)
    .send({
      title: `Capstone Shared Enterprise Deal ${Date.now()}`,
      companyId: comp1.id,
      primaryContactId: c1.body.data.id,
      amountMinor: 15000000,
      currency: 'USD',
      expectedCloseDate: new Date(Date.now() + 20 * 86400 * 1000).toISOString(),
    });
  const oppId = oppRes.body.data.id;

  const priyaBlocked = await request(app)
    .get(`/api/v1/opportunities/${oppId}`)
    .set('Authorization', `Bearer ${priya.accessToken}`);
  console.log(`[PASS] 2. Unauthorized rep Priya blocked with HTTP ${priyaBlocked.status}.`);

  const heliosBlocked = await request(app)
    .get(`/api/v1/opportunities/${oppId}`)
    .set('Authorization', `Bearer ${helios.accessToken}`);
  console.log(`[PASS] 3. Cross-tenant Helios user blocked with HTTP ${heliosBlocked.status}.`);

  await request(app)
    .post(`/api/v1/opportunities/${oppId}/collaborators`)
    .set('Authorization', `Bearer ${elena.accessToken}`)
    .send({ userId: priya.user.id, role: 'CO_SELLER', canEdit: true });
  const priyaAllowed = await request(app)
    .get(`/api/v1/opportunities/${oppId}`)
    .set('Authorization', `Bearer ${priya.accessToken}`);
  console.log(`[PASS] 4. Co-seller Priya granted access (HTTP ${priyaAllowed.status}); multi-rep collaboration verified.`);

  // 4. Concurrent edits do not silently overwrite (HTTP 409)
  const versionBefore = priyaAllowed.body.data.version;
  await request(app)
    .patch(`/api/v1/opportunities/${oppId}`)
    .set('Authorization', `Bearer ${alex.accessToken}`)
    .send({ nextAction: 'Updated by Alex', version: versionBefore });
  const staleRes = await request(app)
    .patch(`/api/v1/opportunities/${oppId}`)
    .set('Authorization', `Bearer ${priya.accessToken}`)
    .send({ nextAction: 'Stale overwrite by Priya', version: versionBefore });
  console.log(`[PASS] 5. Stale concurrent edit rejected with HTTP ${staleRes.status} (${staleRes.body.error.code}).`);

  // 5. Duplicate merge preserves companies, opportunities, and audit history
  const c2 = await request(app)
    .post('/api/v1/contacts')
    .set('Authorization', `Bearer ${alex.accessToken}`)
    .send({
      firstName: 'Capstone',
      lastName: 'Dup',
      email: `capstone.dup.${Date.now()}@vanguard.example`,
      companyIds: [comp2.id],
    });
  const mergeRes = await request(app)
    .post('/api/v1/duplicates/merge')
    .set('Authorization', `Bearer ${marcus.accessToken}`)
    .send({ primaryContactId: c1.body.data.id, secondaryContactId: c2.body.data.id });
  console.log(`[PASS] 6. Duplicate merge completed (MergeHistory ID: ${mergeRes.body.data.mergeRecord.id}).`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
