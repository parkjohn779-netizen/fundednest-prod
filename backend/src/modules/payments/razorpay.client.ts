import Razorpay from 'razorpay';
import { env } from '../../config/env';

export const razorpayClient = new Razorpay({
  key_id: env.RAZORPAY_KEY_ID || 'rzp_test_placeholder',
  key_secret: env.RAZORPAY_KEY_SECRET || 'placeholder',
});
