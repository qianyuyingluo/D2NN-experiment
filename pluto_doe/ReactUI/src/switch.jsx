// From Uiverse.io by namecho - https://uiverse.io/namecho/quiet-panther-93
// MIT License, Copyright (c) namecho (Diff)

import React from "react";
import styles from "./switch.module.css";

export function Switch({ className, ...props }) {
  return (
    <label className={[styles.switch, className].filter(Boolean).join(" ")}>
      <input {...props} className="sr-only" type="checkbox" role="switch" />
      <span className={styles.slider} aria-hidden="true" />
    </label>
  );
}
