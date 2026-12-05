const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { requireAuth } = require('../middleware/auth');

// Seed mock wealth state if not present on user
function getUserWealth(user) {
  if (!user) {
    return {
      authenticated: false,
      tier: 'VIP Luxe 4K (Trial)',
      tier_badge: 'VIP LUXE',
      cine_coins: 750,
      daily_bonus_available: true,
      daily_bonus_amount: 50,
      streak_days: 5,
      storage_quota_gb: 100,
      perks: [
        '4K UHD HDR (2160p) Master Streams',
        'Dolby Atmos & DDP 5.1 Surround Sound',
        'Unlimited Private Storage Offline Downloads',
        'Zero Advertising & Zero Buffering Priority CDN',
        'Early Access Cinema Premiere Pass',
        'Ambient Theater Ambilight Cinema Mode'
      ],
      plans: [
        { id: 'standard', name: 'Standard HD', price: 'Free', coins: 0, maxQuality: '1080p', active: false },
        { id: 'vip_luxe', name: 'VIP Luxe 4K', price: '₹299 / mo', coins: 500, maxQuality: '4K UHD HDR', active: true },
        { id: 'ultra_pass', name: 'Ultra Cinema Pass', price: '₹599 / yr', coins: 1200, maxQuality: 'IMAX 4K Atmos', active: false }
      ]
    };
  }

  // Load from DB or default
  const dbUser = db.findUserById(user.id) || user;
  const wealth = dbUser.wealth || {
    tier: dbUser.role === 'admin' ? 'Ultra Cinema Pass' : 'VIP Luxe 4K',
    tier_badge: dbUser.role === 'admin' ? 'ULTRA 4K' : 'VIP LUXE',
    cine_coins: 850,
    daily_bonus_available: true,
    daily_bonus_amount: 50,
    streak_days: 7,
    last_bonus_date: null
  };

  return {
    authenticated: true,
    user_id: user.id,
    user_name: user.name,
    tier: wealth.tier,
    tier_badge: wealth.tier_badge,
    cine_coins: wealth.cine_coins,
    daily_bonus_available: wealth.daily_bonus_available,
    daily_bonus_amount: wealth.daily_bonus_amount,
    streak_days: wealth.streak_days,
    storage_quota_gb: 250,
    perks: [
      '4K UHD HDR (2160p) Master Streams',
      'Dolby Atmos & DDP 5.1 Surround Sound',
      'Unlimited Private Storage Offline Downloads',
      'Zero Advertising & Zero Buffering Priority CDN',
      'Early Access Cinema Premiere Pass',
      'Ambient Theater Ambilight Cinema Mode'
    ],
    plans: [
      { id: 'standard', name: 'Standard HD', price: 'Free', coins: 0, maxQuality: '1080p', active: wealth.tier === 'Standard HD' },
      { id: 'vip_luxe', name: 'VIP Luxe 4K', price: '₹299 / mo', coins: 500, maxQuality: '4K UHD HDR', active: wealth.tier === 'VIP Luxe 4K' },
      { id: 'ultra_pass', name: 'Ultra Cinema Pass', price: '₹599 / yr', coins: 1200, maxQuality: 'IMAX 4K Atmos', active: wealth.tier === 'Ultra Cinema Pass' }
    ]
  };
}

// 1. GET /api/wealth/status
router.get('/status', (req, res) => {
  try {
    const wealth = getUserWealth(req.user);
    res.json({ success: true, wealth });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 2. POST /api/wealth/claim-bonus
router.post('/claim-bonus', (req, res) => {
  try {
    let coinsEarned = 50;
    let newBalance = 900;
    let streak = 8;

    if (req.user) {
      const dbUser = db.findUserById(req.user.id);
      if (dbUser) {
        if (!dbUser.wealth) {
          dbUser.wealth = {
            tier: 'VIP Luxe 4K',
            tier_badge: 'VIP LUXE',
            cine_coins: 850,
            daily_bonus_available: true,
            streak_days: 7
          };
        }
        dbUser.wealth.cine_coins += coinsEarned;
        dbUser.wealth.streak_days += 1;
        dbUser.wealth.daily_bonus_available = false;
        dbUser.wealth.last_bonus_date = new Date().toISOString();
        db.save();
        newBalance = dbUser.wealth.cine_coins;
        streak = dbUser.wealth.streak_days;
      }
    }

    res.json({
      success: true,
      message: `🎉 Daily reward claimed! +${coinsEarned} CineCoins added to your wealth wallet.`,
      coins_earned: coinsEarned,
      new_balance: newBalance,
      streak_days: streak
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// 3. POST /api/wealth/upgrade
router.post('/upgrade', (req, res) => {
  try {
    const { planId } = req.body;
    let newTier = 'VIP Luxe 4K';
    let newBadge = 'VIP LUXE';

    if (planId === 'ultra_pass') {
      newTier = 'Ultra Cinema Pass';
      newBadge = 'ULTRA 4K';
    } else if (planId === 'standard') {
      newTier = 'Standard HD';
      newBadge = 'STANDARD';
    }

    if (req.user) {
      const dbUser = db.findUserById(req.user.id);
      if (dbUser) {
        if (!dbUser.wealth) dbUser.wealth = { cine_coins: 850, streak_days: 7 };
        dbUser.wealth.tier = newTier;
        dbUser.wealth.tier_badge = newBadge;
        db.save();
      }
    }

    res.json({
      success: true,
      message: `🌟 Membership upgraded to ${newTier}! Enjoy full cinema wealth benefits.`,
      tier: newTier,
      badge: newBadge
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
