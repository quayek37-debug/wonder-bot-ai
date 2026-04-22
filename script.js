/**
 * Deriv Pro Trading Bot - Institutional Grade
 * Volatility 75 Index Trading with EMA Cross + Trend Strategy
 */

// ============================================
// CONFIGURATION & CONSTANTS
// ============================================
const CONFIG = {
    DEMO: {
        appId: 71238,
        token: 'a8o3x9Wzjsssk1Q'
    },
    LIVE: {
        appId: 71236,
        token: 'eBcvBVOLY6iZWCl'
    },
    DEFAULT_SYMBOL: 'R_75',
    WS_URL: 'wss://ws.derivws.com/websockets/v3',
    RECONNECT_DELAY: 3000,
    MAX_RECONNECT_ATTEMPTS: 10
};

// ============================================
// STATE MANAGEMENT
// ============================================
const state = {
    ws: null,
    isConnected: false,
    accountType: 'demo',
    isRunning: false,
    balance: 0,
    currentSymbol: 'R_75',
    ticks: [],
    candles: [],
    indicators: {
        ema9: [],
        ema21: [],
        ema50: [],
        ema200: [],
        atr: [],
        adx: []
    },
    currentPrice: 0,
    tradeInProgress: false,
    currentContractId: null,
    martingaleStep: 0,
    stats: {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        profitLoss: 0,
        currentStreak: 0,
        consecutiveLosses: 0
    },
    signalScore: 0,
    lastCandleTime: null,
    confirmingTicks: 0,
    pendingSignal: null,
    reconnectAttempts: 0
};

// ============================================
// SETTINGS MANAGEMENT
// ============================================
const SettingsManager = {
    load() {
        const saved = localStorage.getItem('derivBotSettings');
        if (saved) {
            return JSON.parse(saved);
        }
        return {
            stakeAmount: 1,
            martingaleEnabled: false,
            maxMartingaleSteps: 5,
            stopLoss: 50,
            takeProfit: 100,
            cooldownPeriod: 5,
            tradeDuration: 1,
            symbol: 'R_75',
            consecutiveLossLimit: 5
        };
    },

    save(settings) {
        localStorage.setItem('derivBotSettings', JSON.stringify(settings));
    },

    get(key) {
        const settings = this.load();
        return settings[key];
    },

    set(key, value) {
        const settings = this.load();
        settings[key] = value;
        this.save(settings);
    }
};

// ============================================
// UI CONTROLLER
// ============================================
const UI = {
    elements: {},

    init() {
        this.elements = {
            statusDot: document.getElementById('statusDot'),
            statusText: document.getElementById('statusText'),
            balanceValue: document.getElementById('balanceValue'),
            symbolValue: document.getElementById('symbolValue'),
            chartSymbol: document.getElementById('chartSymbol'),
            currentPrice: document.getElementById('currentPrice'),
            startStopBtn: document.getElementById('startStopBtn'),
            logsContainer: document.getElementById('logsContainer'),
            scoreFill: document.getElementById('scoreFill'),
            scoreValue: document.getElementById('scoreValue'),
            totalTrades: document.getElementById('totalTrades'),
            wins: document.getElementById('wins'),
            losses: document.getElementById('losses'),
            winRate: document.getElementById('winRate'),
            profitLoss: document.getElementById('profitLoss'),
            currentStreak: document.getElementById('currentStreak'),
            consecutiveLosses: document.getElementById('consecutiveLosses'),
            currentStake: document.getElementById('currentStake'),
            stakeAmount: document.getElementById('stakeAmount'),
            martingaleToggle: document.getElementById('martingaleToggle'),
            maxMartingaleSteps: document.getElementById('maxMartingaleSteps'),
            stopLoss: document.getElementById('stopLoss'),
            takeProfit: document.getElementById('takeProfit'),
            cooldownPeriod: document.getElementById('cooldownPeriod'),
            tradeDuration: document.getElementById('tradeDuration'),
            symbolSelector: document.getElementById('symbolSelector'),
            consecutiveLossLimit: document.getElementById('consecutiveLossLimit')
        };

        this.loadSettings();
        this.bindEvents();
    },

    loadSettings() {
        const settings = SettingsManager.load();
        this.elements.stakeAmount.value = settings.stakeAmount;
        this.elements.martingaleToggle.checked = settings.martingaleEnabled;
        this.elements.maxMartingaleSteps.value = settings.maxMartingaleSteps;
        this.elements.stopLoss.value = settings.stopLoss;
        this.elements.takeProfit.value = settings.takeProfit;
        this.elements.cooldownPeriod.value = settings.cooldownPeriod;
        this.elements.tradeDuration.value = settings.tradeDuration;
        this.elements.symbolSelector.value = settings.symbol;
        this.elements.consecutiveLossLimit.value = settings.consecutiveLossLimit;
    },

    saveSettings() {
        SettingsManager.set('stakeAmount', parseFloat(this.elements.stakeAmount.value));
        SettingsManager.set('martingaleEnabled', this.elements.martingaleToggle.checked);
        SettingsManager.set('maxMartingaleSteps', parseInt(this.elements.maxMartingaleSteps.value));
        SettingsManager.set('stopLoss', parseFloat(this.elements.stopLoss.value));
        SettingsManager.set('takeProfit', parseFloat(this.elements.takeProfit.value));
        SettingsManager.set('cooldownPeriod', parseInt(this.elements.cooldownPeriod.value));
        SettingsManager.set('tradeDuration', parseInt(this.elements.tradeDuration.value));
        SettingsManager.set('symbol', this.elements.symbolSelector.value);
        SettingsManager.set('consecutiveLossLimit', parseInt(this.elements.consecutiveLossLimit.value));
    },

    bindEvents() {
        // Account toggle
        document.querySelectorAll('.toggle-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                document.querySelectorAll('.toggle-btn').forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                state.accountType = e.target.dataset.account;
                this.log(`[INFO] Switched to ${state.accountType.toUpperCase()} account`, 'info');
                
                if (state.isConnected) {
                    WebSocketManager.disconnect();
                    setTimeout(() => WebSocketManager.connect(), 500);
                }
            });
        });

        // Start/Stop button
        this.elements.startStopBtn.addEventListener('click', () => {
            if (state.isRunning) {
                Bot.stop();
            } else {
                this.saveSettings();
                Bot.start();
            }
        });

        // Symbol selector
        this.elements.symbolSelector.addEventListener('change', (e) => {
            state.currentSymbol = e.target.value;
            this.elements.symbolValue.textContent = e.target.value;
            this.elements.chartSymbol.textContent = e.target.value;
            
            if (state.isConnected && !state.isRunning) {
                WebSocketManager.subscribeToSymbol(e.target.value);
            }
        });

        // Input changes auto-save
        const inputs = ['stakeAmount', 'maxMartingaleSteps', 'stopLoss', 'takeProfit', 
                       'cooldownPeriod', 'tradeDuration', 'consecutiveLossLimit'];
        inputs.forEach(id => {
            this.elements[id].addEventListener('change', () => this.saveSettings());
        });

        this.elements.martingaleToggle.addEventListener('change', () => this.saveSettings());
    },

    updateConnectionStatus(connected) {
        state.isConnected = connected;
        if (connected) {
            this.elements.statusDot.classList.add('connected');
            this.elements.statusText.textContent = 'Connected';
        } else {
            this.elements.statusDot.classList.remove('connected');
            this.elements.statusText.textContent = 'Disconnected';
        }
    },

    updateBalance(balance) {
        state.balance = balance;
        this.elements.balanceValue.textContent = `$${balance.toFixed(2)}`;
    },

    updatePrice(price) {
        const prevPrice = state.currentPrice;
        state.currentPrice = price;
        
        this.elements.currentPrice.textContent = price.toFixed(2);
        
        if (price > prevPrice) {
            this.elements.currentPrice.classList.remove('down');
            this.elements.currentPrice.classList.add('up');
        } else if (price < prevPrice) {
            this.elements.currentPrice.classList.remove('up');
            this.elements.currentPrice.classList.add('down');
        }
    },

    updateSignalScore(score, maxScore = 12) {
        state.signalScore = score;
        const percentage = (score / maxScore) * 100;
        this.elements.scoreFill.style.width = `${percentage}%`;
        this.elements.scoreValue.textContent = `${score}/${maxScore}`;
    },

    updateStats(stats) {
        this.elements.totalTrades.textContent = stats.totalTrades;
        this.elements.wins.textContent = stats.wins;
        this.elements.losses.textContent = stats.losses;
        
        const winRate = stats.totalTrades > 0 
            ? ((stats.wins / stats.totalTrades) * 100).toFixed(1) 
            : 0;
        this.elements.winRate.textContent = `${winRate}%`;
        
        this.elements.profitLoss.textContent = `${stats.profitLoss >= 0 ? '+' : ''}$${stats.profitLoss.toFixed(2)}`;
        this.elements.profitLoss.className = `stat-value ${stats.profitLoss >= 0 ? 'positive' : 'negative'}`;
        
        this.elements.currentStreak.textContent = `${stats.currentStreak >= 0 ? '+' : ''}${stats.currentStreak}`;
        this.elements.currentStreak.className = `stat-value ${stats.currentStreak >= 0 ? 'win' : 'loss'}`;
        
        this.elements.consecutiveLosses.textContent = stats.consecutiveLosses;
        
        // Update current stake based on martingale
        const baseStake = SettingsManager.get('stakeAmount');
        const martingaleEnabled = SettingsManager.get('martingaleEnabled');
        const currentStake = martingaleEnabled 
            ? baseStake * Math.pow(2, state.martingaleStep)
            : baseStake;
        this.elements.currentStake.textContent = `$${currentStake.toFixed(2)}`;
    },

    log(message, type = 'info') {
        const timestamp = new Date().toLocaleTimeString();
        const logEntry = document.createElement('div');
        logEntry.className = `log-entry ${type}`;
        logEntry.textContent = `[${timestamp}] ${message}`;
        
        this.elements.logsContainer.appendChild(logEntry);
        this.elements.logsContainer.scrollTop = this.elements.logsContainer.scrollHeight;
        
        // Limit log entries
        while (this.elements.logsContainer.children.length > 100) {
            this.elements.logsContainer.removeChild(this.elements.logsContainer.firstChild);
        }
    },

    showNotification(message, type) {
        const notification = document.createElement('div');
        notification.className = `trade-notification ${type}`;
        notification.textContent = message;
        document.body.appendChild(notification);
        
        setTimeout(() => {
            notification.remove();
        }, 3000);
    }
};

// ============================================
// INDICATORS CALCULATOR
// ============================================
const Indicators = {
    calculateEMA(data, period) {
        if (data.length < period) return [];
        
        const multiplier = 2 / (period + 1);
        const ema = [];
        
        // Calculate SMA for first EMA value
        let sum = data.slice(0, period).reduce((a, b) => a + b, 0);
        ema.push(sum / period);
        
        // Calculate remaining EMA values
        for (let i = period; i < data.length; i++) {
            const value = (data[i] - ema[ema.length - 1]) * multiplier + ema[ema.length - 1];
            ema.push(value);
        }
        
        return ema;
    },

    calculateATR(candles, period = 14) {
        if (candles.length < period + 1) return [];
        
        const atr = [];
        
        for (let i = 1; i < candles.length; i++) {
            const high = candles[i].high;
            const low = candles[i].low;
            const close = candles[i].close;
            const prevClose = candles[i - 1].close;
            
            const tr1 = high - low;
            const tr2 = Math.abs(high - prevClose);
            const tr3 = Math.abs(low - prevClose);
            const tr = Math.max(tr1, tr2, tr3);
            
            if (atr.length === 0) {
                // First ATR is simple average
                if (i < period + 1) {
                    if (i === period) {
                        const trs = [];
                        for (let j = 1; j <= period; j++) {
                            const h = candles[j].high;
                            const l = candles[j].low;
                            const pc = candles[j - 1].close;
                            trs.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
                        }
                        atr.push(trs.reduce((a, b) => a + b, 0) / period);
                    }
                } else {
                    atr.push(tr);
                }
            } else {
                atr.push(((atr[atr.length - 1] * (period - 1)) + tr) / period);
            }
        }
        
        return atr;
    },

    calculateADX(candles, period = 14) {
        if (candles.length < period + 14) return [];
        
        const adx = [];
        const plusDM = [];
        const minusDM = [];
        const tr = [];
        
        // Calculate DM and TR
        for (let i = 1; i < candles.length; i++) {
            const highMove = candles[i].high - candles[i - 1].high;
            const lowMove = candles[i - 1].low - candles[i].low;
            
            plusDM[i] = highMove > lowMove && highMove > 0 ? highMove : 0;
            minusDM[i] = lowMove > highMove && lowMove > 0 ? lowMove : 0;
            
            const highLow = candles[i].high - candles[i].low;
            const highClose = Math.abs(candles[i].high - candles[i - 1].close);
            const lowClose = Math.abs(candles[i].low - candles[i - 1].close);
            tr[i] = Math.max(highLow, highClose, lowClose);
        }
        
        // Smooth DM and TR
        const plusDI = [];
        const minusDI = [];
        
        for (let i = period; i < candles.length; i++) {
            let sumPlusDM = 0, sumMinusDM = 0, sumTR = 0;
            
            for (let j = i - period + 1; j <= i; j++) {
                sumPlusDM += plusDM[j] || 0;
                sumMinusDM += minusDM[j] || 0;
                sumTR += tr[j] || 0;
            }
            
            plusDI[i] = (sumPlusDM / sumTR) * 100;
            minusDI[i] = (sumMinusDM / sumTR) * 100;
        }
        
        // Calculate DX and ADX
        for (let i = period * 2; i < candles.length; i++) {
            const diSum = plusDI[i] + minusDI[i];
            const diDiff = Math.abs(plusDI[i] - minusDI[i]);
            const dx = diSum > 0 ? (diDiff / diSum) * 100 : 0;
            
            if (adx.length === 0) {
                // First ADX is average of first 'period' DX values
                if (i === period * 2) {
                    const dxValues = [];
                    for (let j = period; j <= period * 2; j++) {
                        const dS = plusDI[j] + minusDI[j];
                        const dD = Math.abs(plusDI[j] - minusDI[j]);
                        dxValues.push(dS > 0 ? (dD / dS) * 100 : 0);
                    }
                    adx.push(dxValues.reduce((a, b) => a + b, 0) / period);
                }
            } else {
                adx.push(((adx[adx.length - 1] * (period - 1)) + dx) / period);
            }
        }
        
        return adx;
    },

    updateAll(ticks, candles) {
        const closes = candles.map(c => c.close);
        
        state.indicators.ema9 = this.calculateEMA(closes, 9);
        state.indicators.ema21 = this.calculateEMA(closes, 21);
        state.indicators.ema50 = this.calculateEMA(closes, 50);
        state.indicators.ema200 = this.calculateEMA(closes, 200);
        state.indicators.atr = this.calculateATR(candles, 14);
        state.indicators.adx = this.calculateADX(candles, 14);
    },

    getCurrentValues() {
        const len9 = state.indicators.ema9.length;
        const len21 = state.indicators.ema21.length;
        const len50 = state.indicators.ema50.length;
        const len200 = state.indicators.ema200.length;
        const lenAtr = state.indicators.atr.length;
        const lenAdx = state.indicators.adx.length;
        
        return {
            ema9: len9 > 0 ? state.indicators.ema9[len9 - 1] : null,
            ema21: len21 > 0 ? state.indicators.ema21[len21 - 1] : null,
            ema50: len50 > 0 ? state.indicators.ema50[len50 - 1] : null,
            ema200: len200 > 0 ? state.indicators.ema200[len200 - 1] : null,
            atr: lenAtr > 0 ? state.indicators.atr[lenAtr - 1] : null,
            adx: lenAdx > 0 ? state.indicators.adx[lenAdx - 1] : null
        };
    }
};

// ============================================
// CHART MANAGER
// ============================================
const ChartManager = {
    chart: null,
    
    init() {
        const ctx = document.getElementById('tradingChart').getContext('2d');
        
        this.chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: 'Price',
                        data: [],
                        borderColor: '#3b82f6',
                        backgroundColor: 'rgba(59, 130, 246, 0.1)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.1,
                        pointRadius: 0
                    },
                    {
                        label: 'EMA 9',
                        data: [],
                        borderColor: '#FF6B6B',
                        borderWidth: 1.5,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 0
                    },
                    {
                        label: 'EMA 21',
                        data: [],
                        borderColor: '#4ECDC4',
                        borderWidth: 1.5,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 0
                    },
                    {
                        label: 'EMA 50',
                        data: [],
                        borderColor: '#FFE66D',
                        borderWidth: 1.5,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 0
                    },
                    {
                        label: 'EMA 200',
                        data: [],
                        borderColor: '#95E1D3',
                        borderWidth: 1.5,
                        fill: false,
                        tension: 0.1,
                        pointRadius: 0
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: {
                    intersect: false,
                    mode: 'index'
                },
                plugins: {
                    legend: {
                        display: true,
                        position: 'top',
                        labels: {
                            color: '#9ca3af',
                            usePointStyle: true,
                            pointStyle: 'line'
                        }
                    },
                    tooltip: {
                        enabled: true,
                        mode: 'index',
                        intersect: false
                    }
                },
                scales: {
                    x: {
                        grid: {
                            color: '#374151',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#9ca3af',
                            maxTicksLimit: 10
                        }
                    },
                    y: {
                        grid: {
                            color: '#374151',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#9ca3af'
                        }
                    }
                }
            }
        });
    },

    update(ticks, candles) {
        if (!this.chart) return;
        
        const labels = ticks.map((_, i) => i + 1);
        const prices = ticks.map(t => t.quote);
        
        // Update price dataset
        this.chart.data.labels = labels;
        this.chart.data.datasets[0].data = prices;
        
        // Update EMAs
        const closes = candles.map(c => c.close);
        const offset = labels.length - closes.length;
        
        const ema9 = Indicators.calculateEMA(closes, 9);
        const ema21 = Indicators.calculateEMA(closes, 21);
        const ema50 = Indicators.calculateEMA(closes, 50);
        const ema200 = Indicators.calculateEMA(closes, 200);
        
        // Pad with nulls for alignment
        const pad = (arr) => {
            const padded = new Array(offset).fill(null);
            return padded.concat(arr);
        };
        
        this.chart.data.datasets[1].data = ema9.length > 0 ? pad(ema9) : [];
        this.chart.data.datasets[2].data = ema21.length > 0 ? pad(ema21) : [];
        this.chart.data.datasets[3].data = ema50.length > 0 ? pad(ema50) : [];
        this.chart.data.datasets[4].data = ema200.length > 0 ? pad(ema200) : [];
        
        this.chart.update('none');
    }
};

// ============================================
// SIGNAL ENGINE
// ============================================
const SignalEngine = {
    calculateScore() {
        const values = Indicators.getCurrentValues();
        const price = state.currentPrice;
        let score = 0;
        const details = [];
        
        if (!values.ema9 || !values.ema21 || !values.ema50 || !values.ema200) {
            return { score: 0, direction: null, details: ['Insufficient data'] };
        }
        
        // Trend confirmation (3 points)
        const bullishTrend = values.ema50 > values.ema200 && 
                            values.ema21 > values.ema50 && 
                            price > values.ema50;
        const bearishTrend = values.ema50 < values.ema200 && 
                            values.ema21 < values.ema50 && 
                            price < values.ema50;
        
        if (bullishTrend) {
            score += 3;
            details.push('✓ Bullish trend (+3)');
        } else if (bearishTrend) {
            score += 3;
            details.push('✓ Bearish trend (+3)');
        } else {
            details.push('✗ No clear trend');
        }
        
        // ADX strength (2 points)
        if (values.adx && values.adx > 20) {
            score += 2;
            details.push(`✓ ADX strong: ${values.adx.toFixed(2)} (+2)`);
        } else {
            details.push(values.adx ? `✗ ADX weak: ${values.adx.toFixed(2)}` : '✗ ADX unavailable');
        }
        
        // ATR healthy (2 points)
        if (values.atr && values.atr > 0.5) {
            score += 2;
            details.push(`✓ ATR healthy: ${values.atr.toFixed(2)} (+2)`);
        } else {
            details.push(values.atr ? `✗ ATR low: ${values.atr.toFixed(2)}` : '✗ ATR unavailable');
        }
        
        // EMA cross detection (3 points)
        const prevEma9 = state.indicators.ema9[state.indicators.ema9.length - 2];
        const prevEma21 = state.indicators.ema21[state.indicators.ema21.length - 2];
        
        const bullishCross = prevEma9 <= prevEma21 && values.ema9 > values.ema21;
        const bearishCross = prevEma9 >= prevEma21 && values.ema9 < values.ema21;
        
        if (bullishCross) {
            score += 3;
            details.push('✓ Bullish EMA cross (+3)');
        } else if (bearishCross) {
            score += 3;
            details.push('✓ Bearish EMA cross (+3)');
        } else {
            details.push('✗ No EMA cross');
        }
        
        // Tick confirmation (2 points)
        if (state.confirmingTicks >= 2) {
            score += 2;
            details.push(`✓ Tick confirmation: ${state.confirmingTicks} (+2)`);
        } else {
            details.push(`✗ Tick confirmation: ${state.confirmingTicks}`);
        }
        
        // False signal filters
        const filters = this.checkFilters(values, price);
        if (filters.passed) {
            details.push('✓ All filters passed');
        } else {
            score = Math.max(0, score - 3);
            details.push(`✗ Filter failed: ${filters.reason}`);
        }
        
        return { score, direction: bullishTrend ? 'CALL' : bearishTrend ? 'PUT' : null, details };
    },

    checkFilters(values, price) {
        // ATR too low filter
        if (values.atr && values.atr < 0.3) {
            return { passed: false, reason: 'ATR too low' };
        }
        
        // EMA lines tangled
        const emaSpread = Math.abs(values.ema9 - values.ema21);
        const avgPrice = (values.ema9 + values.ema21) / 2;
        if (avgPrice > 0 && (emaSpread / avgPrice) < 0.001) {
            return { passed: false, reason: 'EMAs tangled' };
        }
        
        // Price overextended from EMA 21
        if (values.ema21) {
            const distance = Math.abs(price - values.ema21) / values.ema21;
            if (distance > 0.02) {
                return { passed: false, reason: 'Price overextended' };
            }
        }
        
        return { passed: true, reason: null };
    },

    evaluate() {
        const result = this.calculateScore();
        UI.updateSignalScore(result.score);
        
        UI.log(`[SCORE] ${result.score}/12 - ${result.details.join(' | ')}`, 'signal');
        
        if (result.score >= 8 && result.direction) {
            return result;
        }
        
        return null;
    }
};

// ============================================
// WEBSOCKET MANAGER
// ============================================
const WebSocketManager = {
    connect() {
        const config = state.accountType === 'demo' ? CONFIG.DEMO : CONFIG.LIVE;
        const wsUrl = `${CONFIG.WS_URL}?app_id=${config.appId}`;
        
        UI.log('[INFO] Connecting to Deriv API...', 'info');
        
        try {
            state.ws = new WebSocket(wsUrl);
            
            state.ws.onopen = () => {
                UI.log('[INFO] WebSocket connected', 'info');
                UI.updateConnectionStatus(true);
                state.reconnectAttempts = 0;
                
                // Authorize
                this.authorize(config.token);
            };
            
            state.ws.onclose = () => {
                UI.log('[INFO] WebSocket disconnected', 'warning');
                UI.updateConnectionStatus(false);
                
                if (state.isRunning) {
                    this.scheduleReconnect();
                }
            };
            
            state.ws.onerror = (error) => {
                UI.log(`[ERROR] WebSocket error: ${error.message}`, 'error');
            };
            
            state.ws.onmessage = (event) => {
                const data = JSON.parse(event.data);
                this.handleMessage(data);
            };
            
        } catch (error) {
            UI.log(`[ERROR] Connection failed: ${error.message}`, 'error');
            this.scheduleReconnect();
        }
    },

    disconnect() {
        if (state.ws) {
            state.ws.close();
            state.ws = null;
        }
    },

    scheduleReconnect() {
        if (state.reconnectAttempts < CONFIG.MAX_RECONNECT_ATTEMPTS) {
            state.reconnectAttempts++;
            const delay = CONFIG.RECONNECT_DELAY * state.reconnectAttempts;
            UI.log(`[INFO] Reconnecting in ${delay/1000}s (attempt ${state.reconnectAttempts})`, 'warning');
            
            setTimeout(() => {
                if (state.isRunning) {
                    this.connect();
                }
            }, delay);
        } else {
            UI.log('[ERROR] Max reconnection attempts reached', 'error');
            Bot.stop();
        }
    },

    send(message) {
        if (state.ws && state.ws.readyState === WebSocket.OPEN) {
            state.ws.send(JSON.stringify(message));
        }
    },

    authorize(token) {
        this.send({
            authorize: token
        });
    },

    subscribeToTicks(symbol) {
        this.send({
            ticks: symbol,
            subscribe: 1
        });
    },

    subscribeToCandles(symbol, granularity = 60) {
        this.send({
            candles: symbol,
            granularity: granularity,
            subscribe: 1
        });
    },

    subscribeToSymbol(symbol) {
        // Unsubscribe from previous symbol first
        this.send({ forget_all: ['ticks', 'candles'] });
        
        setTimeout(() => {
            this.subscribeToTicks(symbol);
            this.subscribeToCandles(symbol, 60);
        }, 500);
    },

    buyContract(contractType, stake, duration) {
        const config = state.accountType === 'demo' ? CONFIG.DEMO : CONFIG.LIVE;
        
        this.send({
            proposal: 1,
            amount: stake,
            basis: 'stake',
            contract_type: contractType,
            currency: 'USD',
            duration: duration,
            duration_unit: 'm',
            symbol: state.currentSymbol
        });
    },

    handleMessage(data) {
        if (data.msg_type === 'authorize') {
            UI.log(`[INFO] Authorized: ${data.authorize.email}`, 'info');
            UI.updateBalance(data.authorize.balance);
            
            // Subscribe to current symbol
            this.subscribeToSymbol(state.currentSymbol);
        }
        
        if (data.msg_type === 'balance') {
            UI.updateBalance(data.balance.balance);
        }
        
        if (data.msg_type === 'tick') {
            this.handleTick(data.tick);
        }
        
        if (data.msg_type === 'candles') {
            state.candles = data.candles.map(c => ({
                time: c.epoch,
                open: c.open,
                high: c.high,
                low: c.low,
                close: c.close
            }));
            Indicators.updateAll(state.ticks, state.candles);
            ChartManager.update(state.ticks, state.candles);
        }
        
        if (data.msg_type === 'ohlc') {
            const candle = data.ohlc;
            const candleData = {
                time: candle.open_time,
                open: parseFloat(candle.open),
                high: parseFloat(candle.high),
                low: parseFloat(candle.low),
                close: parseFloat(candle.close)
            };
            
            // Update last candle or add new one
            const lastCandle = state.candles[state.candles.length - 1];
            if (lastCandle && lastCandle.time === candle.open_time) {
                state.candles[state.candles.length - 1] = candleData;
            } else {
                state.candles.push(candleData);
                if (state.candles.length > 200) {
                    state.candles.shift();
                }
            }
            
            Indicators.updateAll(state.ticks, state.candles);
            ChartManager.update(state.ticks, state.candles);
            
            // Check for new candle
            if (state.lastCandleTime !== candle.open_time) {
                state.lastCandleTime = candle.open_time;
                state.confirmingTicks = 0;
            }
        }
        
        if (data.msg_type === 'proposal') {
            if (data.proposal) {
                this.send({
                    buy: data.proposal.id,
                    price: data.proposal.ask_price
                });
            }
        }
        
        if (data.msg_type === 'buy') {
            state.currentContractId = data.buy.contract_id;
            UI.log(`[TRADE] Contract purchased: ${data.buy.contract_id}`, 'trade');
            state.tradeInProgress = true;
            
            // Monitor contract
            this.send({
                proposal_open_contract: 1,
                subscribe: 1
            });
        }
        
        if (data.msg_type === 'proposal_open_contract') {
            const contract = data.proposal_open_contract;
            if (contract && contract.contract_id === state.currentContractId) {
                if (contract.is_sold) {
                    this.handleContractResult(contract);
                }
            }
        }
    },

    handleTick(tick) {
        const tickData = {
            time: tick.epoch,
            quote: parseFloat(tick.quote)
        };
        
        state.ticks.push(tickData);
        if (state.ticks.length > 100) {
            state.ticks.shift();
        }
        
        UI.updatePrice(tickData.quote);
        ChartManager.update(state.ticks, state.candles);
        
        // Smart entry timing - count confirming ticks
        if (state.pendingSignal) {
            const lastTick = state.ticks[state.ticks.length - 2];
            if (lastTick) {
                if (state.pendingSignal === 'CALL' && tickData.quote > lastTick.quote) {
                    state.confirmingTicks++;
                } else if (state.pendingSignal === 'PUT' && tickData.quote < lastTick.quote) {
                    state.confirmingTicks++;
                } else {
                    state.confirmingTicks = 0;
                    state.pendingSignal = null;
                }
                
                if (state.confirmingTicks >= 2 && state.pendingSignal) {
                    this.executeTrade(state.pendingSignal);
                    state.pendingSignal = null;
                    state.confirmingTicks = 0;
                }
            }
        }
        
        // Evaluate signal if not in trade
        if (!state.tradeInProgress && state.isRunning) {
            const signal = SignalEngine.evaluate();
            if (signal && signal.score >= 8) {
                state.pendingSignal = signal.direction;
                UI.log(`[SIGNAL] ${signal.direction} detected (Score: ${signal.score})`, 'signal');
            }
        }
    },

    executeTrade(direction) {
        if (state.tradeInProgress) {
            UI.log('[WARNING] Trade already in progress', 'warning');
            return;
        }
        
        const stake = this.calculateStake();
        const duration = SettingsManager.get('tradeDuration');
        const contractType = direction === 'CALL' ? 'CALL' : 'PUT';
        
        UI.log(`[SIGNAL] Executing ${direction} trade with $${stake.toFixed(2)} stake`, 'signal');
        
        this.buyContract(contractType, stake, duration);
    },

    handleContractResult(contract) {
        const profit = parseFloat(contract.profit);
        const isWin = profit > 0;
        
        state.stats.totalTrades++;
        
        if (isWin) {
            state.stats.wins++;
            state.stats.profitLoss += profit;
            state.stats.currentStreak = state.stats.currentStreak >= 0 
                ? state.stats.currentStreak + 1 
                : 1;
            state.stats.consecutiveLosses = 0;
            state.martingaleStep = 0;
            
            UI.log(`[RESULT] WIN +$${profit.toFixed(2)}`, 'result');
            UI.showNotification(`WIN +$${profit.toFixed(2)}`, 'call');
        } else {
            state.stats.losses++;
            state.stats.profitLoss += profit;
            state.stats.currentStreak = state.stats.currentStreak <= 0 
                ? state.stats.currentStreak - 1 
                : -1;
            state.stats.consecutiveLosses++;
            
            if (SettingsManager.get('martingaleEnabled')) {
                state.martingaleStep++;
            }
            
            UI.log(`[RESULT] LOSS $${profit.toFixed(2)}`, 'error');
            UI.showNotification(`LOSS $${Math.abs(profit).toFixed(2)}`, 'put');
        }
        
        UI.updateStats(state.stats);
        state.tradeInProgress = false;
        state.currentContractId = null;
        
        // Check protection limits
        this.checkProtectionLimits();
    },

    calculateStake() {
        const baseStake = SettingsManager.get('stakeAmount');
        const martingaleEnabled = SettingsManager.get('martingaleEnabled');
        const maxSteps = SettingsManager.get('maxMartingaleSteps');
        
        if (martingaleEnabled && state.martingaleStep < maxSteps) {
            return baseStake * Math.pow(2, state.martingaleStep);
        }
        
        return baseStake;
    },

    checkProtectionLimits() {
        const stopLoss = SettingsManager.get('stopLoss');
        const takeProfit = SettingsManager.get('takeProfit');
        const consecutiveLossLimit = SettingsManager.get('consecutiveLossLimit');
        
        if (state.stats.profitLoss <= -stopLoss) {
            UI.log(`[PROTECTION] Stop loss reached (-$${stopLoss})`, 'error');
            Bot.stop();
            return;
        }
        
        if (state.stats.profitLoss >= takeProfit) {
            UI.log(`[PROTECTION] Take profit reached (+$${takeProfit})`, 'result');
            Bot.stop();
            return;
        }
        
        if (state.stats.consecutiveLosses >= consecutiveLossLimit) {
            UI.log(`[PROTECTION] Consecutive loss limit reached (${consecutiveLossLimit})`, 'error');
            Bot.stop();
            return;
        }
    }
};

// ============================================
// BOT CONTROLLER
// ============================================
const Bot = {
    start() {
        if (!state.isConnected) {
            UI.log('[ERROR] Not connected. Please wait for connection.', 'error');
            return;
        }
        
        state.isRunning = true;
        UI.elements.startStopBtn.textContent = 'Stop Bot';
        UI.elements.startStopBtn.classList.add('running');
        
        UI.log('[INFO] Bot started', 'info');
        
        // Request balance updates
        WebSocketManager.send({ balance: 1, subscribe: 1 });
    },

    stop() {
        state.isRunning = false;
        state.pendingSignal = null;
        state.confirmingTicks = 0;
        
        UI.elements.startStopBtn.textContent = 'Start Bot';
        UI.elements.startStopBtn.classList.remove('running');
        
        UI.log('[INFO] Bot stopped', 'warning');
    },

    reset() {
        state.martingaleStep = 0;
        state.pendingSignal = null;
        state.confirmingTicks = 0;
    }
};

// ============================================
// INITIALIZATION
// ============================================
document.addEventListener('DOMContentLoaded', () => {
    UI.init();
    ChartManager.init();
    
    UI.log('[INFO] Deriv Pro Bot initialized', 'info');
    UI.log('[INFO] Click "Start Bot" to begin trading', 'info');
    
    // Auto-connect on load
    setTimeout(() => {
        WebSocketManager.connect();
    }, 1000);
});

// Handle page unload
window.addEventListener('beforeunload', () => {
    if (state.ws) {
        state.ws.close();
    }
});
