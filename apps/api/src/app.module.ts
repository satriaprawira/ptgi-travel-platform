import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from './auth/auth.module.js';
import { BookingsModule } from './bookings/bookings.module.js';
import { validate } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { DriversModule } from './drivers/drivers.module.js';
import { FareTableModule } from './fare-table/fare-table.module.js';
import { FaresModule } from './fares/fares.module.js';
import { HealthModule } from './health/health.module.js';
import { HighSeasonRatesModule } from './high-season-rates/high-season-rates.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { ReservationOptionsModule } from './reservation-options/reservation-options.module.js';
import { SettingsModule } from './settings/settings.module.js';
import { SurchargesModule } from './surcharges/surcharges.module.js';
import { UsersModule } from './users/users.module.js';
import { VehiclesModule } from './vehicles/vehicles.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate }),
    DatabaseModule,
    HealthModule,
    // Public (customer)
    ReservationOptionsModule,
    FareTableModule, // GET /v1/fare-table: the price list on the customer pages
    PricingModule,
    BookingsModule, // POST /v1/bookings is public; /v1/admin/bookings is staff-only
    // Admin
    UsersModule, // global: AdminAuthGuard reads the signed-in user through it
    AuthModule,
    VehiclesModule,
    DriversModule,
    FaresModule,
    SurchargesModule,
    HighSeasonRatesModule,
    SettingsModule,
  ],
})
export class AppModule {}
