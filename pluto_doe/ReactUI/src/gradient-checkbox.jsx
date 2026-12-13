// From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/spicy-starfish-71
// MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
// From Uiverse.io by m-muzammal - https://uiverse.io/m-muzammal/bitter-parrot-73
// MIT License, Copyright (c) m-muzammal

import React, { useId } from "react";
import styles from "./gradient-checkbox.module.css";

export function GradientCheckbox({
  id,
  className,
  variant = "check",
  ...props
}) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className={[styles.wrapper, variant === "cross" && styles.cross, className].filter(Boolean).join(" ")}>
      <input {...props} id={inputId} type="checkbox" className="sr-only" />
      <label htmlFor={inputId}>
        <span className={styles.mark} aria-hidden="true" />
      </label>
    </div>
  );
}
