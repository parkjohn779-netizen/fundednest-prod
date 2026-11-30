import Stripe from 'stripe';
import { env } from '../../config/env';

export const stripeClient = new Stripe(env.STRIPE_SECRET_KEY || 'sk_test_placeholder', {
  apiVersion: '2024-06-20',
});
