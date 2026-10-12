import { z } from "zod";
import { seatListSchema, reservationStatusSchema } from "./contracts";

export const operationScheduleSchema = z.object({
  id: z.number(), scheduleDate: z.string(), startTime: z.string(),
  salesOpenAt: z.string().nullable(), salesCloseAt: z.string().nullable(),
  salesClosed: z.boolean(), seats: seatListSchema,
});
export const operationConcertSchema = z.object({
  id: z.number(), title: z.string(), artist: z.string(), venue: z.string(), description: z.string().nullable(),
  status: z.enum(["DRAFT", "PUBLISHED"]), schedules: z.array(operationScheduleSchema),
});
export const admissionSchema = z.object({
  seatId: z.number(), section: z.string(), rowNumber: z.number(), seatNumber: z.number(), admittedAt: z.string().nullable(),
});
export const operationBookingSchema = z.object({
  id: z.number(), reservationKey: z.string(), customer: z.string(), status: reservationStatusSchema,
  concertTitle: z.string(), scheduleDate: z.string(), startTime: z.string(), totalAmount: z.number(), seats: z.array(admissionSchema),
});
export const operationBookingsSchema = z.object({ content: z.array(operationBookingSchema), totalPages: z.number(), totalElements: z.number() });
export type OperationSchedule = z.infer<typeof operationScheduleSchema>;

export function localInput(value: Date): string {
  // All show times in this service are entered in Asia/Seoul, regardless of browser timezone.
  return new Date(value.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 16);
}
