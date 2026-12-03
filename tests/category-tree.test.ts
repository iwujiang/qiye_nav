import {test} from 'node:test'
import assert from 'node:assert/strict'
import {categoryTree,categoryPath} from '../app/composables/useQiye.ts'
test('首页隐藏空分支，保留有可见后代的父级且不产生空节点',()=>{const cats=[{id:'a',name:'父',parentId:null,ownerId:null,priority:100},{id:'b',name:'子',parentId:'a',ownerId:null,priority:100},{id:'c',name:'空分类',parentId:null,ownerId:null,priority:101}];const tree=categoryTree(cats,new Set(['b']));assert.equal(tree.length,1);assert.equal(tree[0].id,'a');assert.equal(tree[0].children[0].id,'b');assert.equal(categoryPath('b',cats),'父 / 子')})
