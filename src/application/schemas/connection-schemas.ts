import { z } from 'zod';

export const createConnectionSchema = z.object({
  // O id de item da Pluggy é um UUID. Validar aqui evita uma ida à Pluggy à toa.
  itemId: z.string().trim().uuid('Cole o itemId do Dashboard da Pluggy (um UUID)'),
});

export type ICreateConnectionBody = z.infer<typeof createConnectionSchema>;
