const KUNNA_URL = process.env.KUNNA_URL;
const TOKEN = process.env.TOKEN;
const ALIAS = process.env.KUNNA_ALIAS;

function createError(code, message, cause) {
    const error = new Error(message);
    error.code = code;
    if (cause) error.cause = cause;
    return error;
}

function getTimeRange() {
    const now = new Date();

    const predictionDate = new Date(now);

    if (now.getHours() >= 23) {
        predictionDate.setDate(predictionDate.getDate() + 1);
    }

    predictionDate.setHours(0, 0, 0, 0);

    const timeEnd = new Date(predictionDate);
    timeEnd.setDate(timeEnd.getDate() - 1);
    timeEnd.setHours(23, 59, 59, 999);

    const timeStart = new Date(timeEnd);
    timeStart.setDate(timeStart.getDate() - 3);
    timeStart.setHours(0, 0, 0, 0);

    return { timeStart, timeEnd, predictionDate };
}

async function fetchKunna(timeStart, timeEnd) {
    const headers = {
        'Content-Type': 'application/json',
        'x-token-open-api': TOKEN
    };

    const body = {
        time_range: {
            start: timeStart.toISOString(),
            end: timeEnd.toISOString()
        },
        aggregation: {
            operations: 'sum',
            interval_minutes: 1440,
            group_by: 'device_id'
        },
        filters: [
            { field: 'device_id', values: [ALIAS] },
            { field: 'magnitude', values: ['electricityfacility'] }
        ],
        export_format: 'json'
    };

    let response;

    try {
        response = await fetch(KUNNA_URL, {
            method: 'POST',
            headers,
            body: JSON.stringify(body)
        });
    } catch (err) {
        throw createError(
            'KUNNA_UNREACHABLE',
            'No se pudo conectar con KUNNA',
            err
        );
    }

    if (!response.ok) {
        throw createError(
            'KUNNA_BAD_STATUS',
            `KUNNA respondió con estado ${response.status}`
        );
    }

    try {
        return await response.json();
    } catch (err) {
        throw createError(
            'KUNNA_INVALID_RESULT',
            'La respuesta de KUNNA no es JSON válido',
            err
        );
    }
}

function processMeasurements(data) {
    const records = data?.data?.records;

    if (!Array.isArray(records) || records.length === 0) {
        throw createError(
            'KUNNA_INVALID_RESULT',
            'La respuesta de KUNNA no contiene registros'
        );
    }

    const columns = Object.keys(records[0]);
    const values = records.map(row =>
        columns.map(column => row[column])
    );

    const timestampIndex = columns.indexOf('timestamp');
    const valueIndex = columns.indexOf('value');

    if (timestampIndex === -1 || valueIndex === -1) {
        throw createError(
            'KUNNA_INVALID_RESULT',
            'No se encuentran las columnas timestamp y value'
        );
    }

    const measurements = values
        .map(row => ({
            timestamp: new Date(row[timestampIndex]),
            consumption: Number(row[valueIndex])
        }))
        .filter(m =>
            !Number.isNaN(m.timestamp.getTime()) &&
            Number.isFinite(m.consumption)
        );

    measurements.sort((a, b) => b.timestamp - a.timestamp);

    if (measurements.length < 3) {
        throw createError(
            'KUNNA_INVALID_RESULT',
            'Se necesitan 3 medidas'
        );
    }

    return measurements.slice(0, 3);
}

function buildFeatures(measurements, predictionDate) {
    const consumo_t = measurements[0].consumption;
    const consumo_t_1 = measurements[1].consumption;
    const consumo_t_2 = measurements[2].consumption;

    const hora = predictionDate.getHours();
    const dia_semana = (predictionDate.getDay() + 6) % 7;
    const mes = predictionDate.getMonth() + 1;
    const dia_mes = predictionDate.getDate();

    return [
        consumo_t,
        consumo_t_1,
        consumo_t_2,
        hora,
        dia_semana,
        mes,
        dia_mes
    ];
}

async function acquireSample() {
    const { timeStart, timeEnd, predictionDate } = getTimeRange();

    const data = await fetchKunna(timeStart, timeEnd);

    const measurements = processMeasurements(data);

    const features = buildFeatures(measurements, predictionDate);

    return {
        source: 'KUNNA',
        deviceId: ALIAS,
        magnitude: 'electricityfacility',
        metric: 'kWh',
        timeStart,
        timeEnd,
        predictionDate,
        measurements,
        features,
        featureCount: features.length
    };
}

module.exports = {
    acquireSample,
    getTimeRange,
    processMeasurements,
    buildFeatures
};