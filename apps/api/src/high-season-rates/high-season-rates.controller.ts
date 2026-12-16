import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '../common/decorators/roles.decorator.js';
import { AdminAuthGuard } from '../common/guards/admin-auth.guard.js';
import { CreateHighSeasonRateDto } from './dto/create-high-season-rate.dto.js';
import { UpdateHighSeasonRateDto } from './dto/update-high-season-rate.dto.js';
import { HighSeasonRatesService } from './high-season-rates.service.js';

/** High-season periods. Every signed-in user can read them; only admins change them, as with route prices. */
@UseGuards(AdminAuthGuard)
@Controller('admin/high-season-rates')
export class HighSeasonRatesController {
  constructor(private readonly rates: HighSeasonRatesService) {}

  @Get()
  list() {
    return this.rates.list();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.rates.get(id);
  }

  @Roles('admin')
  @Post()
  create(@Body() dto: CreateHighSeasonRateDto) {
    return this.rates.create(dto);
  }

  @Roles('admin')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateHighSeasonRateDto) {
    return this.rates.update(id, dto);
  }

  @Roles('admin')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param('id', ParseUUIDPipe) id: string) {
    return this.rates.delete(id);
  }
}
