import {GestureArea} from '/$/Packages/Generic/Frontend/Components/GestureArea/GestureArea.js';

import {AnimationManager} from '/$/Packages/Generic/Frontend/Units/AnimationManager/AnimationManager.js';
import {EventManager} from '/$/Packages/Generic/Frontend/Units/EventManager/EventManager.js';

import {Common} from '/$/Packages/Generic/Js/Common/Common.js';


export class Slider extends GestureArea {
    static _cssUrl = true;
    static _htmlUrl = true;
    static _url = import.meta.url;

    static _eventHandlerDescriptors = {
        animationManager: {
            // stop: function () {
            stop: function (event) {

                // console.log(this._animationManager._elapsedTime, event.detail.elapsedTime)
                this.reset();
            },
        },

        host: {
            capture: function () {
                this._velocity = 0;
                this._animationManager.stop(true);

                if (this.children.length < this.looped + 1) return;

                this._pointer.capture();

                if (!this._pointer.checkCapture()) return;

                this._frameCurrentIndex ??= this.index;

                this._indexLinear = this._frameCurrentIndex;
                this._flipProgress = this._indexLinear + this._animationManager.progress * this._flipDirection;
            },

            flick: function (event) {
                if (event.target != this || !this._pointer.checkCapture()) return;

                this._velocity = this._pointer._velocity.length * this.swipeFactor;
            },

            release: function (event) {
                if (event.target != this || !this._pointer.checkCapture()) return;

                // this.index = this._frameCurrentIndex;
                // this.index = this._frameNextIndex;
                this._velocity = Math.min(this._velocity, this.velocityMax);
                // this._animationManager.start(true);

                // console.log(this._velocity, this._pointer._velocity.length)

                // if (this._velocity) {
                //     this.index = this._frameNextIndex;
                // }
                // else {
                //     this.index = this._animationManager.progress > this.flipProgressThreshold ? this._frameNextIndex : this._frameCurrentIndex;
                // }

                this.index = this._velocity || this._animationManager.progress > this.flipProgressThreshold
                    ? this._frameNextIndex
                    : this._frameCurrentIndex
                ;
            },

            swipe: function (event) {
                if (event.target != this || !this._pointer.checkCapture()) return;

                let flipProgress = this._flipProgress - this._pointer._positionDeltaModified.x / this._sizeInline;

                if (!this.looped) {
                    let elastic = Math.min(this.elastic, this._fields.elastic.constructor._range[1] - 1e-9);
                    flipProgress = Common.toRange(flipProgress, -elastic, (this.children.length - 1) + elastic);
                }

                let flipProgressDelta = flipProgress - this._indexLinear;
                this._flipDirection = Math.sign(flipProgressDelta);
                this._indexLinear += Math.trunc(Math.abs(flipProgressDelta)) * this._flipDirection;
                this._frameCurrentIndex = this._indexLinear;
                this._frameNextIndex = this._frameCurrentIndex + this._flipDirection;
                this._animationManager.progress = Math.abs(flipProgressDelta % 1);

                console.log(flipProgress, this._indexLinear, flipProgressDelta)
            },
        },
    };

    static _fieldDescriptors = {
        _flipDirection: {
            default: 0,

            updateAfter() {
                if (this._value == this._valuePrev) return;

                this._elements.root.inert = !!this._value;
                this._component._animationManager.prepare();
            },

            updateBefore() {
                this._valueSimple = Math.sign(this._valueSimple);
            },
        },


        implicitFlipping: false,
        looped: false,

        autoRefresh: class Field extends super._fieldDescriptors.autoRefresh {
            _updateAfter() {
                let methodName = this._value ? 'observe' : 'unobserve';
                this._component._resizeObserver[methodName](this._component);
            }
        },

        elastic: {
            default: 0,
            range: [0, 1],
        },

        flipProgressThreshold: {
            default: 0.5,
            range: [0, 1],
        },

        friction: {
            default: 10,
            range: [0, Infinity],
        },

        index: class Field extends this._Field {
            static _defaultValue = 0;
            static _externalFlag = true;


            // _valueRaw = undefined;


            _updateAfter() {
                // this._component._frameCurrentIndex = this._value;

                // console.log(this._value)


            }

            _updateBefore() {
                // this._valueRaw = this._valueSimple;
                // this._valueRaw = this._valueSimple;
                this._valueSimple = this._component._processIndex(this._valueSimple);
                // let value = this._component._processIndex(this._valueSimple);

                // if (value) {

                // }

                // if (this._component._flipDirection) {

                // }
                // else if (this._component.implicitFlipping) {
                //     this._component._flipDirection = this._valueSimple - this._value;
                //     this._component._frameNextIndex = this._valueSimple;
                //     this._component._animationManager.start();
                // }
                // else {
                //     this._component._frameCurrentIndex = this._valueSimple;
                // }

                if (
                    this._component._flipDirection
                    && this._valueSimple != this._component._frameCurrentIndex
                    && this._valueSimple != this._component._frameNextIndex
                ) {
                    this._component._indexQueued = this._valueSimple;
                    this._valueSimple = undefined;
                }
                else {
                    this._component._indexQueued = undefined;
                }
            }
        },

        velocityMax: {
            default: Infinity,
            range: [0, Infinity],
        },
    };

    static _shadowOpts = {
        slotAssignment: 'manual',
    };


    static {
        this.init();
    }


    __frameCurrentIndex = undefined;
    __frameNextIndex = undefined;


    _flipProgress = 0;
    _indexLinear = undefined;
    _indexQueued = undefined;
    _mutationObserver = new MutationObserver(this._mutationObserver_callback.bind(this));
    _resizeObserver = new ResizeObserver(this._resizeObserver_callback.bind(this));
    _sizeInline = 0;
    _velocity = 0;

    _animationManager = new AnimationManager().init({
        renderExtra: this._renderer_renderExtra.bind(this),
        sync: true,
    });


    get _frameCurrentIndex() {
        return this.__frameCurrentIndex;
    }
    set _frameCurrentIndex(frameCurrentIndex) {
        this.__frameCurrentIndex = this._processIndex(frameCurrentIndex);
        this._assignFrame(this._elements.slotCurrent, this._frameCurrentIndex);
    }

    get _frameNextIndex() {
        return this.__frameNextIndex;
    }
    set _frameNextIndex(frameNextIndex) {
        frameNextIndex = this._processIndex(frameNextIndex);
        this.__frameNextIndex = frameNextIndex != this._frameCurrentIndex ? frameNextIndex : undefined;
        this._assignFrame(this._elements.slotNext, this._frameNextIndex);
    }


    get values() {
        return this.__values;
    }
    set values(values) {
        this.__values = values;
        this.reset();
    }


    _assignFrame(frame, frameIndex) {
        let element = this.children[frameIndex];
        element ? frame.assign(element) : frame.assign();
    }

    _init() {
        this._animationManager.addElements([this._elements.frameCurrent, this._elements.frameNext]);
        this._mutationObserver.observe(this, {childList: true});
        EventManager.applyEventHandlers(this._eventHandlers.animationManager, this._animationManager);
    }

    _mutationObserver_callback() {
        this._animationManager.stop();
        // this._frameCurrentIndex = undefined;
        this.refreshField('index');
    }

    _processIndex(index) {
        if (!this.children.length || index?.constructor != Number) return index;

        let f = this.looped ? Common.toRing : Common.toRange;

        return f(index, 0, this.children.length - 1);
    }

    _renderer_renderExtra() {
        // this._velocity = Math.max(0, this._velocity - this.friction);
        // this._animationManager.speedFactor = Math.max(1, this._velocity / this.flickVelocityMin);
        this._animationManager.speedFactor = Math.max(1, this._animationManager.speedFactor / 0.9);
        this._animationManager.speedFactor = this._velocity / this.flickVelocityMin || 1;

        // console.log(this._velocity)
    }

    _resizeObserver_callback() {
        this._refreshAuto();
    }


    refresh() {
        this._sizeInline = this.getSize('inline');
    }

    reset() {
        super.reset();

        this._flipDirection = undefined;
        this._flipProgress = 0;
        this._frameCurrentIndex = this.index;
        this._frameNextIndex = undefined;
    }
}
