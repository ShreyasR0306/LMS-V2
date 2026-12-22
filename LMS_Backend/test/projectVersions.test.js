const test = require('node:test');
const assert = require('node:assert/strict');
const { getChangedProjectFields } = require('../src/utils/projectVersions');

const project = {
  name: 'Desktop Suite',
  description: 'License managed application',
  version: '1.0',
  features: ['offline', 'updates'],
  licenseTypes: [{ type: 'annual', duration: 365 }],
};
const fields = Object.keys(project);

test('a version-only edit is detected as a clone operation', () => {
  assert.deepEqual(getChangedProjectFields(project, { ...project, version: '2.0' }, fields), ['version']);
});

test('edits to other project data update the same record, not a version clone', () => {
  assert.deepEqual(getChangedProjectFields(project, { ...project, version: '2.0', description: 'Updated' }, fields), ['description', 'version']);
});

test('form string features compare to stored feature arrays without false changes', () => {
  assert.deepEqual(getChangedProjectFields(project, { ...project, features: 'offline, updates' }, fields), []);
});
