// From Uiverse.io by PriyanshuGupta28 - https://uiverse.io/PriyanshuGupta28/bright-swan-54
// MIT License, Copyright (c) PriyanshuGupta28 (Priyanshu Gupta)
import React from 'react'
import styles from './range-slider.module.css'

export function RangeSlider({className, ...props}) {
  return <input min={0} max={100} {...props} type="range"
    className={[styles.slider,className].filter(Boolean).join(' ')} />
}
