import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import type { DateFormatOption } from '../enums';

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function formatInHotelTimeZone(
  dateInput: Date | string | number,
  timeZone: string,
  pattern: string,
): string {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const zoned = new TZDate(date, timeZone);
  return format(zoned, pattern);
}

export function formatHotelDate(
  dateInput: Date | string | number,
  timeZone: string,
  dateFormat: DateFormatOption = 'dd/MM/yyyy',
): string {
  return formatInHotelTimeZone(dateInput, timeZone, dateFormat);
}

export function formatHotelDateTime(
  dateInput: Date | string | number,
  timeZone: string,
  dateFormat: DateFormatOption = 'dd/MM/yyyy',
): string {
  return formatInHotelTimeZone(dateInput, timeZone, `${dateFormat} HH:mm`);
}
