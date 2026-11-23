import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { DiscoveryFilters } from '../hooks/useDiscovery';
import { COMMON_ALLERGENS, Allergen, FoodType } from '../../../types/models';

interface FilterSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: DiscoveryFilters;
  onApply: (filters: DiscoveryFilters) => void;
}

const RADIUS_OPTIONS = [
  { label: '2 km', value: 2000 },
  { label: '5 km', value: 5000 },
  { label: '10 km', value: 10000 },
  { label: '15 km', value: 15000 },
  { label: '25 km', value: 25000 },
];

const DIETARY_OPTIONS: { label: string; value: FoodType | 'all' }[] = [
  { label: 'All Food', value: 'all' },
  { label: 'Vegetarian', value: 'vegetarian' },
  { label: 'Vegan', value: 'vegan' },
  { label: 'Non-Vegetarian', value: 'non_vegetarian' },
];

export const FilterSheet: React.FC<FilterSheetProps> = ({
  visible,
  onClose,
  filters,
  onApply,
}) => {
  const [radius, setRadius] = React.useState(filters.radiusMeters);
  const [foodType, setFoodType] = React.useState(filters.foodType);
  const [excludedAllergens, setExcludedAllergens] = React.useState<Allergen[]>(
    filters.excludeAllergens
  );

  const toggleAllergen = (allergen: Allergen) => {
    if (excludedAllergens.includes(allergen)) {
      setExcludedAllergens(excludedAllergens.filter((a) => a !== allergen));
    } else {
      setExcludedAllergens([...excludedAllergens, allergen]);
    }
  };

  const handleApply = () => {
    onApply({
      ...filters,
      radiusMeters: radius,
      foodType,
      excludeAllergens: excludedAllergens,
    });
    onClose();
  };

  const handleReset = () => {
    setRadius(15000);
    setFoodType('all');
    setExcludedAllergens([]);
  };

  return (
    <Modal visible={visible} onClose={onClose} title="Discovery Filters">
      <ScrollView style={styles.scroll}>
        {/* Search Radius */}
        <Text style={styles.sectionHeader}>Search Distance</Text>
        <View style={styles.optionRow}>
          {RADIUS_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.value}
              onPress={() => setRadius(opt.value)}
              style={[styles.chip, radius === opt.value && styles.chipSelected]}
            >
              <Text style={[styles.chipText, radius === opt.value && styles.chipTextSelected]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Dietary Preference */}
        <Text style={styles.sectionHeader}>Dietary Category</Text>
        <View style={styles.optionRow}>
          {DIETARY_OPTIONS.map((opt) => (
            <TouchableOpacity
              key={opt.value}
              onPress={() => setFoodType(opt.value)}
              style={[styles.chip, foodType === opt.value && styles.chipSelected]}
            >
              <Text style={[styles.chipText, foodType === opt.value && styles.chipTextSelected]}>
                {opt.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Allergen Exclusions */}
        <Text style={styles.sectionHeader}>Exclude Dishes Containing Allergens</Text>
        <Text style={styles.hint}>Hide listings with any of the selected allergens:</Text>
        <View style={styles.optionRow}>
          {COMMON_ALLERGENS.map((allergen) => {
            const isExcluded = excludedAllergens.includes(allergen);
            return (
              <TouchableOpacity
                key={allergen}
                onPress={() => toggleAllergen(allergen)}
                style={[styles.chip, isExcluded && styles.allergenChipExcluded]}
              >
                <Text
                  style={[
                    styles.chipText,
                    isExcluded && styles.allergenChipTextExcluded,
                  ]}
                >
                  {isExcluded ? '✕ ' : ''}
                  {allergen.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Actions */}
        <View style={styles.buttonRow}>
          <Button
            title="Reset"
            variant="ghost"
            onPress={handleReset}
            style={styles.resetBtn}
          />
          <Button
            title="Apply Filters"
            onPress={handleApply}
            style={styles.applyBtn}
          />
        </View>
      </ScrollView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  scroll: {
    maxHeight: 480,
  },
  sectionHeader: {
    fontSize: 14,
    fontWeight: '700',
    color: '#111827',
    marginTop: 12,
    marginBottom: 8,
  },
  hint: {
    fontSize: 12,
    color: '#6b7280',
    marginBottom: 8,
  },
  optionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 8,
  },
  chip: {
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    backgroundColor: '#ffffff',
  },
  chipSelected: {
    backgroundColor: '#16a34a',
    borderColor: '#16a34a',
  },
  chipText: {
    fontSize: 12,
    color: '#374151',
    fontWeight: '500',
    textTransform: 'capitalize',
  },
  chipTextSelected: {
    color: '#ffffff',
    fontWeight: '700',
  },
  allergenChipExcluded: {
    backgroundColor: '#fee2e2',
    borderColor: '#ef4444',
  },
  allergenChipTextExcluded: {
    color: '#b91c1c',
    fontWeight: '700',
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 20,
    marginBottom: 8,
    gap: 12,
  },
  resetBtn: {
    flex: 1,
  },
  applyBtn: {
    flex: 2,
  },
});
