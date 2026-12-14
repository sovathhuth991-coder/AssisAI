/**
 * Legacy entry point. The real data layer lives in ./dataStore, which
 * runs on JSON files locally and on Firestore in cloud mode.
 *
 * Every method on the old sync `db` is now ASYNC here — call with await.
 */
const dataStore = require('./dataStore');

module.exports = {
  uid: dataStore.uid,
  hashPassword: dataStore.hashPassword,
  all: dataStore.all,
  insert: dataStore.insert,
  update: dataStore.update,
  remove: dataStore.remove,
  removeWhere: dataStore.removeWhere,
  seedUsers: dataStore.seedUsers,
  getAiSettings: dataStore.getAiSettings,
  saveAiSettings: dataStore.saveAiSettings,
  // back-compat alias
  seed: dataStore.seedUsers,
};
