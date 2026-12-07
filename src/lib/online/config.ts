// Where Shufflevale Online's server is: the Supabase project's address and its publishable key. Both are meant to be
// public (every copy of the app has them): what keeps rooms private is the rules in supabase/online.sql. The secret
// key and the database's password must never be put here.
import Constants from 'expo-constants';

export const SUPABASE_URL = '';
export const SUPABASE_KEY = '';

/** Whether this is the Shufflevale Online test app (see app.config.js), with its server set up. */
export const ONLINE = Constants.expoConfig?.extra?.online === true && !!SUPABASE_URL && !!SUPABASE_KEY;
