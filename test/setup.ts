/**
 * Roda antes de qualquer import dos testes: `env.ts` lê `process.env` no
 * carregamento e derruba o processo se faltar algo obrigatório.
 */
process.env.NODE_ENV = 'test';
process.env.MONGO_URI ??= 'mongodb://127.0.0.1:27017/dindin-test-unused';
process.env.JWT_ACCESS_SECRET ??= 'segredo-de-teste-com-mais-de-32-caracteres-ok';
