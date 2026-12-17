const kunnaService = require('../services/kunna.service');
const sampleService = require('../services/sample.service');

function health(req, res) {
    res.status(200).json({
        status: 'ok',
        service: 'acquisition-service'
    });
}

async function createSample(req, res) {
    try {
        // Obtener la muestra completa desde KUNNA
        const sampleData = await kunnaService.acquireSample();

        // Almacenar la muestra en MongoDB
        const sample = await sampleService.saveSample(sampleData);

        // Devolver los datos almacenados
        res.status(201).json({
            dataId: sample._id,
            features: sample.features,
            featureCount: sample.featureCount,
            createdAt: sample.createdAt
        });

    } catch (error) {
        console.error(error);

        res.status(500).json({
            message: 'Internal server error'
        });
    }
}

module.exports = {
    health,
    createSample
};
