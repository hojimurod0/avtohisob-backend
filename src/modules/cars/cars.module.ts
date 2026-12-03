import { Module } from '@nestjs/common';
import { CarsController } from './cars.controller.js';
import { CarsService } from './cars.service.js';
import { CarPhotosController } from './car-photos.controller.js';
import { CarPhotosService } from './car-photos.service.js';

@Module({
  controllers: [CarsController, CarPhotosController],
  providers: [CarsService, CarPhotosService],
  exports: [CarsService],
})
export class CarsModule {}
