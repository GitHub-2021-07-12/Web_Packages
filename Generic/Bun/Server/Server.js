import * as PathManager from 'path';

import {Db} from '/$/Packages/Generic/Bun/Db/Db.js';

import {ObjectManager} from '/$/Packages/Generic/Js/ObjectManager/ObjectManager.js';


export class Server {
    static _appDirAlias = '@';
    static _appDirAliasRegExp = null;
    static _authRecordExpiration = 10;
    static _authRecordsCountMax = 3;
    static _rootDirAlias = '$';
    static _rootDirAliasRegExp = null;
    static _routeRest = '/rest/';
    static _routeWebSocket = '/ws';
    static _tlsDescriptor = null;
    static _tlsDir = '';
    static _tlsPort = 443;

    static _responses = {
        empty: new Response(),
        error: new Response(null, {status: 500}),
        notModified: new Response(null, {status: 304}),
    };

    static _restMethods = {
        auth: {
            async logIn([name, password], request) {
                let token = await this._logInClient(name, password);

                if (!token) {
                    throw new Error('verification');
                }

                this._attachToken(request, token);

                return token;
            },

            logOut([allTokens = false], request) {
                let loggedOut = this._logOutClient(request, allTokens);

                if (!loggedOut) {
                    throw new Error('verification');
                }

                this._attachToken(request);

                return true;
            },

            async register([name, password, data = {}], request) {
                let registered = await this._registerClient(name, password, data);

                if (!registered) {
                    throw new Error('uniqueness');
                }

                let token = await this._logInClient(name, password);
                this._attachToken(request, token);

                return token;
            },

            verify([], request) {
                return !!this._verifyClient(request, true);
            },
        },
    };

    static _tokenCookieDescriptors = {
        tokenRest: this._routeRest,
        tokenWebSocket: this._routeWebSocket,
    };


    static init() {
        this._appDirAliasRegExp = new RegExp(`.*?[${this._appDirAlias}]/`);
        this._rootDirAliasRegExp = new RegExp(`.*?[${this._rootDirAlias}]/`);

        let tlsCert = Bun.file(`${this._tlsDir}/fullchain.pem`);
        let tlsKey = Bun.file(`${this._tlsDir}/privkey.pem`);
        this._tlsDescriptor = {
            cert: tlsCert.size ? tlsCert : null,
            key: tlsKey.size ? tlsKey : null,
        };
    }


    static {
        this.init();
    }


    _appDir = '';
    _db = null;
    _dirCache = false;
    _pathEntry = '';
    _pathError = '';
    _port = null;
    _restMethods = {};
    _rootDir = '';
    _routes = {};
    _server = null;
    _webSocketHandler = null;

    _db_opts = {
        functions: undefined,
        cookieOpts: undefined,
        path: '',
        sqlDir: '',
        transactions: undefined,
    };

    _routeDescriptors = {
        detailed: {},
        dir: {},
        empty: [],
        entry: [],
        error: [],
    };


    _attachToken(request, token = '') {
        let cookieOpts = {
            httpOnly: true,
            maxAge: token ? this.constructor._authRecordExpiration : 0,
            name: undefined,
            path: undefined,
            value: token,
        }

        for (let [name, path] of Object.entries(this.constructor._tokenCookieDescriptors)) {
            cookieOpts.name = name;
            cookieOpts.path = path;
            request.cookies.set(cookieOpts);
        }
    }

    async _callRestMethod(request) {
        let method = this._restMethods?.[request.params.scope]?.[request.params.method];
        let responseBody = {};

        if (method) {
            let args = [];

            try {
                args = request.body ? await request.body.json() : Bun.JSON5.parse(request.params.args);
            }
            catch {}

            try {
                responseBody.result = await method(args, request);
            }
            catch (error) {
                responseBody.error = error?.message ?? error;
            }
        }
        else {
            responseBody.error = 'method';
        }

        return Response.json(responseBody);
    }

    _createRoutes() {
        let callRestMethod = this._callRestMethod.bind(this);
        let routesDir = {
            ...this._routeDescriptors.dir,
            [`/${this.constructor._appDirAlias}/*`]: this._appDir,
            [`/${this.constructor._rootDirAlias}/*`]: this._rootDir,
        };
        let routesEntry = [...this._routeDescriptors.entry || [], '/'];
        let routesError = [...this._routeDescriptors.error || [], '/*'];
        let sendResponseEntry = this._sendResponse.bind(this, this._pathEntry);
        let sendResponseError = this._sendResponse.bind(this, this._pathError);

        this._routes = {
            [this.normalizePath(`${this.constructor._routeRest}/:scope/:method`)]: callRestMethod,
            [this.normalizePath(`${this.constructor._routeRest}/:scope/:method/:args`)]: callRestMethod,
            [this.normalizePath(this.constructor._routeWebSocket)]: this._upgradeWebSocket.bind(this),
        };

        for (let routeEmpty of this._routeDescriptors.empty || []) {
            this._routes[this.normalizePath(routeEmpty)] = this.constructor._responses.empty;
        }

        for (let routeEntry of routesEntry) {
            this._routes[this.normalizePath(routeEntry)] = sendResponseEntry;
        }

        for (let routeError of routesError) {
            this._routes[this.normalizePath(routeError)] = sendResponseError;
        }

        for (let k in routesDir) {
            this._routes[k] = {
                dir: this.resolvePath(routesDir[k]),
                statCache: this._dirCache,
            };
        }

        for (let k in this._routeDescriptors.detailed) {
            let prop = this._routeDescriptors.detailed[k];
            this._routes[this.normalizePath(k)] = prop instanceof Function ? prop.bind(this) : prop;
        }
    }

    _createToken() {
        return crypto.randomUUID();
    }

    async _defineDb() {
        if (!this._db_opts?.path) return;

        this._normalizeDbTransactions();
        this._db = await new Db().init(this._db_opts);
    }

    async _logInClient(name, password) {
        if (!this._db) return null;

        let client = this._db.executeStatement('getClientByName', {name})[0];

        if (!client || !await Bun.password.verify(password, client.passwordHash)) return null;

        this._db.executeStatement('removeAuthRecordsExpired', {client_id: client.id, expiration: this.constructor._authRecordExpiration});
        let authRecordsCount = this._db.executeStatement('getAuthRecordsCount', {client_id: client.id})[0].count;
        let authRecordsExcessiveCount = authRecordsCount - this.constructor._authRecordsCountMax + 1;

        if (authRecordsExcessiveCount > 0) {
            this._db.executeStatement('removeAuthRecordsExessive', {client_id: client.id, count: authRecordsExcessiveCount});
        }

        let token = this._createToken();
        this._db.executeStatement('addAuthRecord', {client_id: client.id, token});

        return token;
    }

    _logOutClient(request, allTokens = false) {
        if (!this._db) return false;

        let client = this._verifyClient(request);
        let statementParams = allTokens ? {client_id: client.id} : {token: client.token};
        this._db.executeStatement('removeAuthRecord', statementParams);

        return true;
    }

    _normalizeDbTransactions() {
        for (let k in this._db_opts.transactions) {
            this._db_opts.transactions[k] = this._db_opts.transactions[k].bind(this);
        }
    }

    _normalizeRestMethods() {
        let restMethods = ObjectManager.extendObject(this._restMethods, this.constructor._restMethods);
        this._restMethods = ObjectManager.copyObject(restMethods, (restMethod) => restMethod?.bind?.(this));
    }

    _normalizeWebSocketHandler() {
        for (let k in this._webSocketHandler) {
            let prop = this._webSocketHandler[k];

            if (prop instanceof Function) {
                this._webSocketHandler[k] = prop.bind(this);
            }
        }
    }

    async _registerClient(name, password, data = {}) {
        if (!this._db) return false;

        let statementParams = {
            ...data,
            name,
            passwordHash: await Bun.password.hash(password),
        };

        try {
            this._db.executeStatement('addClient', statementParams);
        }
        catch {
            return false;
        }

        return true;
    }

    _resolvePaths() {
        this._appDir = this.resolvePath(this._appDir);
        this._rootDir = this.resolvePath(this._rootDir);
        this._pathEntry = this.resolvePath(this._pathEntry);
        this._pathError = this.resolvePath(this._pathError);
        this._db_opts.path = this.resolvePath(this._db_opts.path);
        this._db_opts.sqlDir = this.resolvePath(this._db_opts.sqlDir);
    }

    _sendResponse(path, request) {
        return this._sendResponseRedirect(request) || this._sendResponseFile(path, request);
    }

    _sendResponseFile(path, request) {
        let file = Bun.file(path);

        return file.lastModified == request.headers.get('if-none-match')
            ? this.constructor._responses.notModified.clone()
            : new Response(file, {headers: {'etag': file.lastModified}})
        ;
    }

    _sendResponseRedirect(request) {
        if (!request.url.includes('//www.')) return null;

        return Response.redirect(request.url.replace('//www.', '//'), 301);
    }

    _upgradeWebSocket(request) {
        let upgraded = this._server.upgrade(request, {data: {client: this._verifyClient(request, true)}});

        return upgraded ? null : this.constructor._responses.error.clone();
    }

    _verifyClient(request, silent = false) {
        if (!this._db) return null;

        let statementParams = {
            expiration: this.constructor._authRecordExpiration,
            token: request.cookies.get('tokenRest') || request.cookies.get('tokenWebSocket'),
        };
        let client = this._db.executeStatement('getClientByToken', statementParams)[0] || null;

        if (!client && !silent) {
            throw new Error('verification');
        }

        return client;
    }


    async init({
        appDir = undefined,
        dirCache = undefined,
        pathEntry = undefined,
        pathError = undefined,
        port = undefined,
        restMethods = undefined,
        rootDir = undefined,
        routeDescriptors = undefined,
    } = {}) {
        ObjectManager.assignProps(
            this,
            {
                _appDir: appDir,
                _dirCache: dirCache,
                _pathEntry: pathEntry,
                _pathError: pathError,
                _port: port,
                _restMethods: restMethods,
                _rootDir: rootDir,
                _routeDescriptors: routeDescriptors,
            },
        );

        this._resolvePaths();
        this._createRoutes();
        await this._defineDb();
        this._normalizeRestMethods();
        this._normalizeWebSocketHandler();

        return this;
    }

    normalizePath(path) {
        return PathManager.normalize(path).replaceAll('\\', '/');
    }

    resolvePath(path) {
        if (!path) return path;

        path = path
            .replace(this.constructor._appDirAliasRegExp, `${this._appDir}/`)
            .replace(this.constructor._rootDirAliasRegExp, `${this._rootDir}/`)
        ;

        return this.normalizePath(PathManager.resolve(path));
    }

    async run() {
        if (this._server) return;

        if (!this._port) {
            let server = Bun.serve({routes: {'/': this.constructor._responses.empty}});
            this._port = server.port;
            await server.stop(true);
        }

        this._server = Bun.serve({
            development: false,
            port: this._port,
            routes: this._routes,
            tls: this._port == this.constructor._tlsPort ? this.constructor._tlsDescriptor : null,
            websocket: this._webSocketHandler,
        });

        console.log(`Server.run: ${this._server.url}`);
    }

    async stop() {
        await this._server.stop(true);
        this._server = null;

        console.log('Server.stop');
    }
};
