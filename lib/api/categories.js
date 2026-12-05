// xyOps API Layer - Event Categories
// Copyright (c) 2019 - 2026 PixlCore LLC
// Released under the BSD 3-Clause License.
// See the LICENSE.md file in this repository.

const fs = require('fs');
const assert = require("assert");
const async = require('async');
const Tools = require("pixl-tools");

class Categories {
	
	api_get_categories(args, callback) {
		// get list of all categories
		var self = this;
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			// return items and list header
			var cats = self.getUserLimitedCategories( self.getComputedUser(user) );
			
			callback({
				code: 0,
				rows: cats,
				list: { length: cats.length }
			});
			
		} ); // loaded session
	}
	
	api_get_category(args, callback) {
		// get single category for editing
		var self = this;
		var params = Tools.mergeHashes( args.params, args.query );
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			
			var category = Tools.findObject( self.categories, { id: params.id } );
			if (!category) return self.doError('notfound', "Failed to locate category: " + params.id, callback);
			
			if (!self.requireCategoryPrivilege(user, category.id, callback)) return;
			
			// success, return item
			callback({ code: 0, category: category });
			
		} ); // loaded session
	}
	
	api_create_category(args, callback) {
		// add new category
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		// auto-generate unique ID if not specified
		if (!params.id) params.id = Tools.generateShortID('ca');
		
		if (!this.requireValidCategoryData(params, true, callback)) return;
		
		if (!params.limits) params.limits = [];
		if (!params.actions) params.actions = [];
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'create_categories', callback)) return;
			if (!self.requireCategoryPrivilege(user, params.id, callback)) return;
			
			// Category defaults can launch events, including workflows with replays.
			var actions = params.actions;
			if (!self.requireWorkflowPrivileges(user, null, actions, callback)) return;
			self.verifyDeepWorkflowAccess(user, null, actions, function(err) {
				if (err) return self.doError('access', err.message || err, callback);
				
				args.user = user;
				args.session = session;
				
				params.username = user.username || user.id;
				params.created = params.modified = Tools.timeNow(true);
				params.revision = 1;
				
				// category id must be unique
				if (Tools.findObject(self.categories, { id: params.id })) {
					return self.doError('category', "That Category ID already exists: " + params.id, callback);
				}
				
				// deleting will produce a "hole" in the sort orders, so we have to find the max + 1
				params.sort_order = -1;
				self.categories.forEach( function(category_def) {
					if (category_def.sort_order > params.sort_order) params.sort_order = category_def.sort_order;
				});
				params.sort_order++;
				
				self.logAPI(6, "Creating new category: " + params.title, params);
				
				self.storage.listPush( 'global/categories', params, function(err) {
					if (err) {
						return self.doError('category', "Failed to create category: " + err, callback);
					}
					
					self.logAPI(6, "Successfully created category: " + params.title, params);
					self.logTransaction('category_create', params.title, self.getClientInfo(args, { category: params, keywords: [ params.id ] }));
					
					// add to in-memory cache
					self.categories.push( Tools.copyHash(params, true) );
					
					// send api response
					callback({ code: 0, category: params });
					
					// update all users
					self.doUserBroadcastAllCategories();
					
				} ); // listPush
			}); // verifyDeepWorkflowAccess
		} ); // loadSession
	}
	
	api_update_category(args, callback) {
		// update existing category
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireValidCategoryData(params, false, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_categories', callback)) return;
			if (!self.requireCategoryPrivilege(user, params.id, callback)) return;
			
			// Category defaults can launch events, including workflows with replays.
			var actions = params.actions || (Tools.findObject(self.categories, { id: params.id }) || {}).actions;
			if (!self.requireWorkflowPrivileges(user, null, actions, callback)) return;
			self.verifyDeepWorkflowAccess(user, null, actions, function(err) {
				if (err) return self.doError('access', err.message || err, callback);
				
				args.user = user;
				args.session = session;
				
				params.modified = Tools.timeNow(true);
				params.revision = "+1";
				
				self.logAPI(6, "Updating category: " + params.id, params);
				
				self.storage.listFindUpdate( 'global/categories', { id: params.id }, params, function(err, category) {
					if (err) {
						return self.doError('category', "Failed to update category: " + err, callback);
					}
					
					self.logAPI(6, "Successfully updated category: " + category.title, params);
					self.logTransaction('category_update', category.title, self.getClientInfo(args, { category: category, keywords: [ params.id ] }));
					
					// update in-memory cache
					Tools.mergeHashInto( Tools.findObject( self.categories, { id: params.id } ) || {}, category );
					
					// send api response
					callback({ code: 0 });
					
					// update all users
					self.doUserBroadcastAllCategories();
					
				} ); // listFindUpdate
			}); // verifyDeepWorkflowAccess
		} ); // loadSession
	}
	
	api_delete_category(args, callback) {
		// delete existing category
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams(params, {
			id: ['string', /^[a-z0-9_]+$/]
		}, callback)) return;
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'delete_categories', callback)) return;
			if (!self.requireCategoryPrivilege(user, params.id, callback)) return;
			
			args.user = user;
			args.session = session;
			
			// make sure no events are assigned to category
			if (Tools.findObjects(self.events, { category: params.id }).length) {
				return self.doError('category', "Failed to delete category: Still in use by one or more events.", callback);
			}
			
			self.logAPI(6, "Deleting category: " + params.id, params);
			
			self.storage.listFindDelete( 'global/categories', { id: params.id }, function(err, category) {
				if (err) {
					return self.doError('category', "Failed to delete category: " + err, callback);
				}
				
				self.logAPI(6, "Successfully deleted category: " + category.title, category);
				self.logTransaction('category_delete', category.title, self.getClientInfo(args, { category: category, keywords: [ params.id ] }));
				
				// remove from in-memory cache
				Tools.deleteObject( self.categories, { id: params.id } );
				
				// send api response
				callback({ code: 0 });
				
				// update all users
				self.doUserBroadcastAllCategories();
				
			} ); // listFindDelete
		} ); // loadSession
	}
	
	api_multi_update_category(args, callback) {
		// reorder multiple categories in one call
		var self = this;
		if (!this.requirePost(args, callback)) return;
		
		var params = args.params;
		if (!this.requireMaster(args, callback)) return;
		
		if (!this.requireParams({ items: params.items }, { items: 'array' }, callback)) return;
		if (!params.items.length) return this.doError('api', "items must contain at least one category update.", callback);
		
		// Validate the full batch and map category IDs to their new sort positions.
		var update_map = Object.create(null);
		for (var idx = 0; idx < params.items.length; idx++) {
			var item = params.items[idx];
			if (!Tools.isaHash(item)) return this.doError('api', 'items[' + idx + '] must be an object.', callback);
			if (Object.keys(item).some( key => (key != 'id') && (key != 'sort_order') )) {
				return this.doError('api', 'items[' + idx + '] may contain only id and sort_order.', callback);
			}
			if (!this.requireParams(item, {
				id: ['string', /^[a-z0-9_]+$/],
				sort_order: 'number'
			}, callback)) return;
			if (!Number.isSafeInteger(item.sort_order) || (item.sort_order < 0)) {
				return this.doError('api', 'items[' + idx + '].sort_order must be a non-negative integer.', callback);
			}
			update_map[item.id] = item.sort_order;
		}
		
		this.loadSession(args, function(err, session, user) {
			if (err) return self.doError('session', err.message, callback);
			if (!self.requireValidUser(session, user, callback)) return;
			if (!self.requirePrivilege(user, 'edit_categories', callback)) return;
			if (!self.requireCategoryPrivilege(user, '*', callback)) return;
			
			// Check access to the saved category actions before reordering.
			var actions = params.items.flatMap(item => (Tools.findObject(self.categories, { id: item.id }) || {}).actions || []);
			if (!self.requireWorkflowPrivileges(user, null, actions, callback)) return;
			self.verifyDeepWorkflowAccess(user, null, actions, function(err) {
				if (err) return self.doError('access', err.message || err, callback);
				
				args.user = user;
				args.session = session;
				
				self.logAPI(9, "Performing multi-category update", params);
				
				self.storage.listEachPageUpdate( 'global/categories',
					function(items, callback) {
						// update page
						var num_updates = 0;
						
						for (var idx = 0, len = items.length; idx < len; idx++) {
							var item = items[idx];
							if (item.id && (item.id in update_map)) {
								item.sort_order = update_map[item.id];
								num_updates++;
							}
						}
						
						callback( null, !!num_updates );
					},
					function(err) {
						if (err) return callback(err);
						
						self.logAPI(6, "Successfully updated multiple categories");
						self.logTransaction('category_multi_update', '', self.getClientInfo(args, { 
							updated: ['sort_order']
						}));
						
						callback({ code: 0 });
						
						// update cache in background
						self.storage.listGet( 'global/categories', 0, 0, function(err, items) {
							if (err) {
								// this should never fail, as it should already be cached
								self.logError('storage', "Failed to cache categories: " + err);
								return;
							}
							self.categories = items;
							self.doUserBroadcastAllCategories();
						});
					}
				); // listEachPageUpdate
			}); // verifyDeepWorkflowAccess
		}); // loadSession
	}
	
	requireValidCategoryData(params, creating, callback) {
		// Validate text types before requireParams checks titles and icons and
		// cleans notes.  Only creation requires a title.
		var title_rule = ['string', /\S/];
		var required = { id: ['string', /^[a-z0-9_]+$/] };
		var optional = {
			enabled: [/^(boolean|number)$/, /^(true|false|0|1)$/],
			color: 'string',
			icon: 'string',
			notes: 'string',
			limits: 'array',
			actions: 'array'
		};
		if (creating) required.title = title_rule;
		else optional.title = title_rule;
		
		if (!this.validateOptionalParams(params, optional, callback)) return false;
		if (!this.requireParams(params, required, callback)) return false;
		
		// Use the same palette as the category editor and allow clearing the color.
		if (params.color && !Tools.findObject(this.config.getPath('ui.category_colors') || [], { id: params.color })) {
			return this.doError('api', "color must be a configured category color.", callback);
		}
		// Creation assigns sort order on the server.  Updates may supply it.
		if (!creating && ('sort_order' in params) && (!Number.isSafeInteger(params.sort_order) || (params.sort_order < 0))) {
			return this.doError('api', "sort_order must be a non-negative integer.", callback);
		}
		return this.requireValidLimits(params, callback) && this.requireValidActions(params, callback);
	}
	
}; // class Categories

module.exports = Categories;
