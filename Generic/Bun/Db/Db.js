import * as PathManager from 'path';

import {Database} from 'bun:sqlite';


export class Db {
    static _sqlInitKey = 'init';


    _db = null;
    _dbPath = '';
    _functions = {};
    _queries = {};
    _statements = {};
    _transactions = {};


    _defineDb(opts) {

        // try {
            // this._db = new Database(this._dbPath, opts);
            // this._db.close();
            this._db = new Database(this._dbPath, opts);

            if (!Bun.file(this._dbPath).size) {
                this.executeQuery(this.constructor._sqlInitKey);
            }
        // }
        // catch {}
    }

    _defineFunctions(functionDescriptors) {
        this._functions = {};

        for (let k in functionDescriptors) {
            let functionDescriptor = functionDescriptors[k];

            if (!(functionDescriptor instanceof Array)) {
                functionDescriptor = [functionDescriptor];
            }

            this._functions[k] = this._db.function(k, ...functionDescriptor);
        }
    }

    async _defineStatements() {
        this._statements = {};
        this.addStatements(await this._loadSql('statements'));
    }

    _defineTransactions(transactions) {
        this._transactions = {};

        for (let k in transactions) {
            this._transactions[k] = this._db.transaction(transactions[k]);
        }
    }

    async _loadSql(type) {
        let glob = new Bun.Glob(`${this._sqlDir}/${type}/*.sql`);
        let pathIterator = glob.scan({
            absolute: true,
            onlyFiles: true,
        });
        let storage = {};

        try {
            for await (let path of pathIterator) {
                storage[PathManager.basename(path, '.sql')] = await Bun.file(path).text();
            }
        }
        catch {}

        return storage;
    }


    addQuery(sql) {
        Object.assign(this._queries, sql);
    }

    addStatements(sql) {
        for (let k in sql) {
            try {
                this._statements[k] = this._db.prepare(sql[k]);
            }
            catch (error) {
                console.error('Db.addStatements');
                console.log({error: error.message, key: k});
                console.log();
            }
        }
    }

    clearCache() {
        this._db.clearQueryCache();
    }

    close() {
        this._db.close();
    }

    executeQuery(key) {
        let query = this._queries[key];

        return query ? this._db.run(query) : null;
    }

    executeQuerySql(sql) {
        return this._db.run(sql);
    }

    executeStatement(key, params = null, asTable = false) {
        let statement = this._statements[key];

        if (!statement) return null;

        return asTable
            ? {
                columnNames: statement.columnNames,
                rows: statement.values(params),
            }
            : statement.all(params)
        ;
    }

    executeStatementSql(sql) {
        return this._db.query(sql).all();
    }

    executeTransaction(key, ...args) {
        let transaction = this._transactions[key];

        return transaction ? transaction(...args) : null;
    }

    getCulumnNames(key) {
        return this._statements[key]?.columnNames ?? null;
    }

    async init({
        functions = undefined,
        opts = undefined,
        path,
        sqlDir,
        transactions = undefined,
    }) {
        this._dbPath = path;
        this._sqlDir = sqlDir;
        this._queries = await this._loadSql('queries');
        this._defineDb(opts);
        this._defineFunctions(functions);
        await this._defineStatements();
        this._defineTransactions(transactions);

        return this;
    }
}
