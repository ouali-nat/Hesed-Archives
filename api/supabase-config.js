module.exports = (_req, res) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0");
  res.status(200).send(
    "window.HES_SUPABASE_URL = " + JSON.stringify(process.env.SUPABASE_URL || "") + ";\n" +
    "window.HES_SUPABASE_ANON_KEY = " + JSON.stringify(process.env.SUPABASE_ANON_KEY || "") + ";\n"
  );
};
