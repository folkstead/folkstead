import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { startDisplayMode } from "./display-mode";
import { startNative } from "#platform/web";
import { router } from "./router";
import "./styles.css";

startDisplayMode();
startNative();

const container = document.getElementById("root");
if (!container) throw new Error("The application root is missing");

createRoot(container).render(<StrictMode><RouterProvider router={router} /></StrictMode>);
