import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { LoginThrottle } from '../auth/login-throttle.js';
import { AdminAuthGuard } from '../common/guards/admin-auth.guard.js';
import { BookingsService } from './bookings.service.js';
import { ConfirmBookingDto } from './dto/confirm-booking.dto.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';
import { PromoteBookingDto } from './dto/promote-booking.dto.js';
import { RescheduleBookingDto, ReschedulePreviewQueryDto } from './dto/reschedule-booking.dto.js';
import { ScheduleQueryDto } from './dto/schedule-query.dto.js';

/** Saved bookings per visitor per hour: each one sends emails, so the public form can't be used to spam. */
export const MAX_BOOKINGS_PER_IP_PER_HOUR = 20;

/** Public: the reservation form's "Confirm reservation". */
@Controller('bookings')
export class BookingsController {
  // The same fixed-window counter as sign-in. Only saved bookings count, so a customer trying other times
  // because no car is free isn't locked out.
  private readonly perIp = new LoginThrottle(MAX_BOOKINGS_PER_IP_PER_HOUR, 60 * 60 * 1000);

  constructor(private readonly bookings: BookingsService) {}

  @Post()
  async create(
    @Body() dto: CreateBookingDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ) {
    const ip = request.ip ?? 'unknown';
    const wait = this.perIp.retryAfterSeconds(ip);
    if (wait > 0) {
      response.setHeader('Retry-After', String(wait));
      throw new HttpException(
        'Too many reservations from this connection. Please try again later, or chat with us on WhatsApp.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    const receipt = await this.bookings.create(dto);
    this.perIp.recordFailure(ip);
    return receipt;
  }
}

/** Staff: the Bookings Queue. */
@UseGuards(AdminAuthGuard)
@Controller('admin/bookings')
export class AdminBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  list() {
    return this.bookings.list();
  }

  // Declared before ':id' so "schedule" and "waitlist" aren't read as booking ids.
  @Get('schedule')
  schedule(@Query() query: ScheduleQueryDto) {
    return this.bookings.schedule(query.date, query.days);
  }

  @Get('waitlist')
  waitlist() {
    return this.bookings.waitlist();
  }

  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.get(id);
  }

  @Get(':id/assignment-options')
  assignmentOptions(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.assignmentOptions(id);
  }

  /** The booking's emails and their status (never their content), and whether email is switched on. */
  @Get(':id/emails')
  emails(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.listEmails(id);
  }

  @Post(':id/emails/:emailId/retry')
  @HttpCode(HttpStatus.OK)
  retryEmail(@Param('id', ParseUUIDPipe) id: string, @Param('emailId', ParseUUIDPipe) emailId: string) {
    return this.bookings.retryEmail(id, emailId);
  }

  /** Before moving a booking: is the new time free, which cars and drivers are, and what would it cost. */
  @Get(':id/reschedule-preview')
  reschedulePreview(@Param('id', ParseUUIDPipe) id: string, @Query() query: ReschedulePreviewQueryDto) {
    return this.bookings.reschedulePreview(id, query);
  }

  /** Moves a new or confirmed booking to another time (and vehicle, driver, price). */
  @Patch(':id')
  reschedule(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RescheduleBookingDto) {
    return this.bookings.reschedule(id, dto);
  }

  @Post(':id/confirm')
  @HttpCode(HttpStatus.OK)
  confirm(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ConfirmBookingDto) {
    return this.bookings.confirm(id, dto);
  }

  @Post(':id/promote')
  @HttpCode(HttpStatus.OK)
  promote(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PromoteBookingDto) {
    return this.bookings.promote(id, dto.overbook ?? false);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.cancel(id);
  }
}
