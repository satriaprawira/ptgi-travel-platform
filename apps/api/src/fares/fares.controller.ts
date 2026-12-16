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
import { CreateFareDto } from './dto/create-fare.dto.js';
import { UpdateFareDto } from './dto/update-fare.dto.js';
import { FaresService } from './fares.service.js';

/**
 * Route pricing (base fare per airport + area). Every signed-in user can read it; only admins add, edit,
 * hide or delete routes (UAT feedback 4, item 7). Airports are fixed; areas can be added with a route.
 */
@UseGuards(AdminAuthGuard)
@Controller('admin/fares')
export class FaresController {
  constructor(private readonly fares: FaresService) {}

  @Get()
  list() {
    return this.fares.list();
  }

  /** The airports and areas "+ Add Route" offers. Declared before ':id' so it isn't read as an id. */
  @Get('choices')
  choices() {
    return this.fares.listChoices();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.fares.get(id);
  }

  @Roles('admin')
  @Post()
  create(@Body() dto: CreateFareDto) {
    return this.fares.create(dto);
  }

  @Roles('admin')
  @Patch(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFareDto) {
    return this.fares.update(id, dto);
  }

  @Roles('admin')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  delete(@Param('id', ParseUUIDPipe) id: string) {
    return this.fares.delete(id);
  }
}
