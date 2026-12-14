import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startDisplayMode, startNative } from "#platform/web";
import { router } from "./router";
import { startInstallPrompt } from "./notifications/install-prompt";
import "./leading-styles.css";
import "./styles.css";

startDisplayMode();
startNative();
startInstallPrompt();

const container = document.getElementById("root");
if (!container) throw new Error("The application root is missing");

createRoot(container).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
