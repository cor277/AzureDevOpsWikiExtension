import "azure-devops-ui/Core/override.css";
import "./hub.scss";

import * as React from "react";
import * as ReactDOM from "react-dom";
import * as SDK from "azure-devops-extension-sdk";
import { SurfaceBackground, SurfaceContext } from "azure-devops-ui/Surface";
import { App } from "./App";

SDK.init({ loaded: false, applyTheme: true }).then(async () => {
  await SDK.ready();
  ReactDOM.render(
    <SurfaceContext.Provider value={{ background: SurfaceBackground.neutral }}>
      <App />
    </SurfaceContext.Provider>,
    document.getElementById("root"),
    () => SDK.notifyLoadSucceeded()
  );
});
