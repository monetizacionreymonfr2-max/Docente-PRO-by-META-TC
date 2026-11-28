import test from 'node:test';
import assert from 'node:assert/strict';
import {camposPpa,fichaVacia,normalizarFicha,faltantes} from '../src/lib/camila/fichaPpa.ts';
test('la ficha incompleta no se considera lista',()=>{assert.equal(faltantes(fichaVacia()).length,10);});
test('normaliza únicamente datos previstos y no inventa faltantes',()=>{const f=normalizarFicha({titulo:'  Mi proyecto ',grado:123,extra:'no'});assert.equal(f.titulo,'Mi proyecto');assert.equal(f.grado,'');assert.equal(Object.keys(f).length,10);assert.equal(faltantes(f).length,9);});
test('limita tamaño y acepta ficha completa',()=>{const f=normalizarFicha(Object.fromEntries(camposPpa.map(([k])=>[k,'a'.repeat(4500)])));assert.equal(f.titulo.length,4000);assert.equal(faltantes(f).length,0);});
