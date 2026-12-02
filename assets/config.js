/* ==========================================================================
   VOUCHRA BACKEND CONFIGURATION
   Paste your free Supabase Project URL & anon key (Supabase -> Project
   Settings -> API). When empty, accounts and audits are stored in this
   browser only, which is clearly labelled inside the workspace.
   ========================================================================== */
window.VOUCHRA_CONFIG = {
  SUPABASE_URL: '',      // e.g. 'https://xxxxxxxxxxxx.supabase.co'
  SUPABASE_ANON_KEY: '', // e.g. 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...'
  API_ANALYZE_URL: '/api/analyze'
};

// Load the Supabase SDK only when keys are configured (keeps first load fast).
(function () {
  var c = window.VOUCHRA_CONFIG;
  if (c.SUPABASE_URL && c.SUPABASE_ANON_KEY) {
    document.write('<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"><\/script>');
  }
})();
