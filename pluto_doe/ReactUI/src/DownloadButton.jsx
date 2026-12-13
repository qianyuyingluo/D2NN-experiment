// From Uiverse.io by Creatlydev - https://uiverse.io/Creatlydev/grumpy-crab-66
// MIT License, Copyright (c) Creatlydev (Samir Yangua Ruiz)


import React from "react";
import styles from "./download-button.module.css";

export function DownloadButton({
  className,
  type = "button",
  children = "保存相位 PNG",
  ...props
}) {
  return (
    <button {...props} type={type} className={[styles.button, className].filter(Boolean).join(" ")}>
      <svg
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        viewBox="0 0 24 24"
        height="40"
        width="40"
        className={styles.icon}
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <path fill="none" d="M0 0h24v24H0z" stroke="none" />
        <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2" />
        <path d="M7 11l5 5l5 -5" />
        <path d="M12 4l0 12" />
      </svg>
      <span>{children}</span>
    </button>
  );
}
