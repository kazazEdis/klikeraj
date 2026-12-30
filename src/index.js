import Share from "./Share";
import React from "react";
import ReactDOM from "react-dom/client";
import "./index.css";
import App from "./App";

window.addEventListener("hashchange", () => window.location.reload());
const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    {window.location.hash.startsWith("#view=") ? <Share /> : <App />}
  </React.StrictMode>,
);

if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
  window.addEventListener("load", () =>
    navigator.serviceWorker
      .register("/sw.js")
      .catch(() => console.warn("Offline mode unavailable")),
  );
}
