import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { WeatherSvgIconComponent } from './weather-svg-icons.component';

/** The weather icons used by the home weather card (weather-widget2). */
@NgModule({
  imports: [CommonModule],
  declarations: [WeatherSvgIconComponent],
  exports: [WeatherSvgIconComponent]
})
export class WeatherWidgetModule {}
