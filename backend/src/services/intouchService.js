// backend/src/services/intouchService.js
const IntouchApi = require('intouch-payments');

class IntouchService {
  constructor() {
    this.intouch = null;
    this.isInitialized = false;
  }

  initialize() {
    if (this.isInitialized) return this.intouch;
    
    const username = process.env.INTOUCH_USERNAME;
    const accountNo = process.env.INTOUCH_ACCOUNT_NO;
    const partnerPassword = process.env.INTOUCH_PARTNER_PASSWORD;
    const callbackUrl = process.env.INTOUCH_CALLBACK_URL;
    
    if (!username || !accountNo || !partnerPassword) {
      console.error('Intouch credentials missing. Please check your .env file');
      return null;
    }
    
    this.intouch = new IntouchApi(username, accountNo, partnerPassword, callbackUrl);
    this.isInitialized = true;
    console.log('✅ Intouch payment service initialized');
    return this.intouch;
  }

  getInstance() {
    if (!this.isInitialized) {
      return this.initialize();
    }
    return this.intouch;
  }

  /**
   * Request a payment from a customer's mobile money account
   * @param {number} amount - Amount in RWF
   * @param {string} phoneNumber - Customer phone number (format: 2507XXXXXXXX)
   * @param {string} transactionId - Unique reference for this transaction
   * @returns {Promise<object>} Payment initiation response
   */
  async requestPayment(amount, phoneNumber, transactionId) {
    const intouch = this.getInstance();
    if (!intouch) {
      throw new Error('Intouch service not initialized');
    }
    
    // Clean phone number (remove +, spaces, ensure 250 format)
    let cleanPhone = phoneNumber.replace(/[\s\+]/g, '');
    if (cleanPhone.startsWith('0')) {
      cleanPhone = '250' + cleanPhone.substring(1);
    }
    if (!cleanPhone.startsWith('250')) {
      cleanPhone = '250' + cleanPhone;
    }
    
    console.log(`💰 Intouch payment request: ${amount} RWF to ${cleanPhone}, ref: ${transactionId}`);
    
    try {
      const result = await intouch.requestPayment(amount, cleanPhone, transactionId);
      console.log('Intouch payment response:', result);
      return result;
    } catch (error) {
      console.error('Intouch payment error:', error);
      throw error;
    }
  }

  /**
   * Check account balance
   * @returns {Promise<number>} Current balance in RWF
   */
  async getBalance() {
    const intouch = this.getInstance();
    if (!intouch) {
      throw new Error('Intouch service not initialized');
    }
    
    try {
      const balance = await intouch.getBalance();
      console.log(`💰 Intouch balance: ${balance} RWF`);
      return balance;
    } catch (error) {
      console.error('Error getting balance:', error);
      throw error;
    }
  }
}

module.exports = new IntouchService();